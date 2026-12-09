import pg from 'pg';
import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {validateFile,references,MAX_ROOM_FILE_BYTES,MAX_ROOM_PIXELS,validId} from './files.mjs';
const valid = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s);
export function assertTestDatabase(connectionString) {
  const u = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(u.protocol) || !['127.0.0.1','localhost','[::1]'].includes(u.hostname)
      || !/^\/tas_board_test(?:_[a-z0-9_]+)?$/.test(u.pathname) || u.search || u.hash)
    throw new Error('Only dedicated loopback tas_board_test databases are allowed');
}
// Dedicated test DB only; production adapter/migrations are deliberately not enabled.
export async function openPostgresJournal(connectionString, options) {
  assertTestDatabase(connectionString);
  return openJournal(connectionString, options);
}

export function openStagingPostgresJournal(connectionString) {
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1'
      || url.pathname !== '/tas_board_staging' || url.search || url.hash)
    throw new Error('A dedicated loopback tas_board_staging database is required');
  return openJournal(connectionString);
}

// Private Timeweb VPC addresses can present a self-signed TLS certificate, while
// the API's Npgsql Prefer/Require modes do not require CA verification.
// Keep TLS encryption and never relax certificate checks on public endpoints.
export function hostedPostgresSsl(host, mode='Prefer', ca) {
  const policy = String(mode).toLowerCase();
  if (!['disable', 'allow', 'prefer', 'require', 'verifyca', 'verifyfull'].includes(policy))
    throw new Error('Unsupported hosted PostgreSQL SSL mode');
  const octets = isIP(host) === 4 ? host.split('.').map(Number) : [];
  const privateIp = octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168);
  if (policy === 'disable') {
    if (!privateIp) throw new Error('Unencrypted hosted PostgreSQL requires a private IPv4 address');
    return false;
  }
  return {rejectUnauthorized: !!ca || !privateIp || policy === 'verifyca' || policy === 'verifyfull', ...(ca && {ca})};
}

export function openHostedPostgresJournal(ca) {
  if (!process.env.PGDATABASE)
    throw new Error('A hosted board database is required');
  return openJournal(undefined, {
    hostedSchema: true,
    poolOptions: {
      options: '-c search_path=tas_board_pilot,pg_catalog',
      ssl: hostedPostgresSsl(process.env.PGHOST, process.env.TAS_BOARD_HOSTED_PG_SSL_MODE, ca),
      max: 4,
    },
  });
}

// Only the dedicated RT-02 browser runner may seed old-format data in
// the disposable .NET test database. Close the Node writer before SignalR joins.
function assertSignalRFixture(connectionString,restore=false) {
  const u=new URL(connectionString);
  if(process.env.TAS_SIGNALR_RT02_TEST_ONLY!=='1' || !['postgres:','postgresql:'].includes(u.protocol) ||
    u.hostname!=='127.0.0.1'||u.port!=='15439'||u.username!=='platform_tests'||(restore?!/^\/platform_tests_restore_[a-f0-9]{32}$/.test(u.pathname):u.pathname!=='/platform_tests')||u.search||u.hash)
    throw new Error('Dedicated RT-02 loopback test database required');
}

// Single persistent read-only observer on the existing disposable fixture.
// Do not compete for a new PostgreSQL backend during the measured burst.
// No new connection limit, retry, or production credential.
const scaleMetricsSql=`SELECT json_build_object('commits',xact_commit,'rollbacks',xact_rollback,'blocksRead',blks_read,'blocksHit',blks_hit,'tuplesReturned',tup_returned,'tuplesFetched',tup_fetched,'tuplesInserted',tup_inserted,'tuplesUpdated',tup_updated,'connections',numbackends,'active',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND state='active' AND pid<>pg_backend_pid()),'waiting',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type IS NOT NULL AND state='active' AND pid<>pg_backend_pid()),'ungrantedLocks',(SELECT count(*) FROM pg_locks WHERE NOT granted), 'maxConnections',current_setting('max_connections')::int) AS metrics FROM pg_stat_database WHERE datname=current_database()`;
export async function openSignalRScaleMetricsReader(connectionString) {
  assertSignalRFixture(connectionString);
  const c=new pg.Client({connectionString,application_name:'tas-scale-metrics',
    options:'-c default_transaction_read_only=on -c statement_timeout=3500',
    connectionTimeoutMillis:4000,query_timeout:4000});
  let fault=null;
  const code=e=>typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?e.code:null;
  c.on('error',e=>{fault=Object.assign(new Error('Isolated metrics connection failed'),{code:code(e)});});
  try{
    await c.connect();
    const x=await c.query('SHOW default_transaction_read_only');
    if(x.rows[0]?.default_transaction_read_only!=='on')throw new Error('Read-only metrics connection required');
  }catch(e){await c.end().catch(()=>{});throw new Error('BLOCKED: isolated metrics connection unavailable'+(code(e)?' SQLSTATE '+code(e):''));}
  return {
    async sample(){
      if(fault)throw fault;
      const x=await c.query(scaleMetricsSql);
      const row=x.rows[0]?.metrics;
      if(x.rowCount!==1||!row||!Number.isFinite(row.connections)||!Number.isFinite(row.maxConnections))throw new Error('Invalid isolated PostgreSQL metrics');
      return row;
    },
    close:()=>c.end()
  };
}

export async function openSignalRCompatibilityFixture(connectionString,{restore=false}={}) {
  assertSignalRFixture(connectionString,restore);
  const client=new pg.Client({connectionString});
  await client.connect();
  try{
    if(!restore)await client.query(`CREATE SCHEMA IF NOT EXISTS tas_board_rt02_test;
      CREATE TABLE IF NOT EXISTS tas_board_rt02_test.writer_fence (
        singleton boolean PRIMARY KEY CHECK(singleton), mode text NOT NULL CHECK(mode IN ('socketio','signalr','paused')));
      INSERT INTO tas_board_rt02_test.writer_fence VALUES(true,'socketio') ON CONFLICT DO NOTHING;`);
  }finally{await client.end();}
  return openJournal(connectionString,{writerFence:true,poolOptions:{options:'-c search_path=tas_board_rt02_test,pg_catalog'}});
}

// A compare-and-swap on the singleton row drains all old transactions holding
// FOR SHARE locks before granting the next transport. No automatic failover.
export async function switchSignalRFixtureWriter(connectionString,expected,next,{restore=false}={}) {
  assertSignalRFixture(connectionString,restore);
  if(!['socketio:signalr','socketio:paused','signalr:paused','paused:signalr'].includes(expected+':'+next))throw new Error('Invalid writer transition: forward only');
  const c=new pg.Client({connectionString});await c.connect();
  try{
    await c.query("SET lock_timeout='10s'");
    const result=await c.query('UPDATE tas_board_rt02_test.writer_fence SET mode=$1 WHERE singleton=true AND mode=$2',[next,expected]);
    if(result.rowCount!==1)throw new Error('Writer fence transition rejected');
  }finally{await c.end();}

}

async function openJournal(connectionString, {beforeCheckpointCommit=async()=>{}, workspace, hostedSchema = false, poolOptions, writerFence=false} = {}) {
  const pool = new pg.Pool({connectionString, max: 12, connectionTimeoutMillis: 3000, ...poolOptions});
  if (hostedSchema || workspace) await pool.query('CREATE SCHEMA IF NOT EXISTS tas_board_pilot');
  await pool.query(`CREATE TABLE IF NOT EXISTS board_heads (
    workspace text NOT NULL, board text NOT NULL, revision integer NOT NULL DEFAULT 0,
    bytes bigint NOT NULL DEFAULT 0, PRIMARY KEY(workspace,board));
    CREATE TABLE IF NOT EXISTS board_frames (
    workspace text NOT NULL, board text NOT NULL, seq integer NOT NULL,
    actor text NOT NULL, message_id text NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL,
    PRIMARY KEY(workspace,board,seq), UNIQUE(workspace,board,actor,message_id),
    FOREIGN KEY(workspace,board) REFERENCES board_heads(workspace,board));
    ALTER TABLE board_frames ADD COLUMN IF NOT EXISTS file_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
    CREATE TABLE IF NOT EXISTS board_checkpoints (
    workspace text NOT NULL, board text NOT NULL, base integer NOT NULL, actor text NOT NULL,
    message_id text NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL, file_ids jsonb NOT NULL,
    PRIMARY KEY(workspace,board), FOREIGN KEY(workspace,board) REFERENCES board_heads(workspace,board));
    CREATE TABLE IF NOT EXISTS board_receipts (
    workspace text NOT NULL, board text NOT NULL, kind text NOT NULL, actor text NOT NULL,
    message_id text NOT NULL, seq integer NOT NULL, digest text NOT NULL,
    PRIMARY KEY(workspace,board,kind,actor,message_id),
    FOREIGN KEY(workspace,board) REFERENCES board_heads(workspace,board));
    CREATE TABLE IF NOT EXISTS board_files (
    workspace text NOT NULL, board text NOT NULL, id text NOT NULL, actor text NOT NULL,
    name text NOT NULL, mime_type text NOT NULL, data bytea NOT NULL, sha256 text NOT NULL,
    size integer NOT NULL, width integer NOT NULL, height integer NOT NULL, pixels bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace,board,id),
    FOREIGN KEY(workspace,board) REFERENCES board_heads(workspace,board));`);
  // Production before explicit migration has no fence. After provisioning,
  // every legacy mutating transaction must acquire the same shared row lock.
  // Startup/DDL changes are performed only in the agreed maintenance window.
  const requireWriter=async c=>{
    if(hostedSchema){
      const exists=(await c.query("SELECT to_regclass('tas_board_pilot.writer_fence') IS NOT NULL AS present")).rows[0].present;
      if(!exists)return;
    }else if(!writerFence)return;
    const schema=hostedSchema?'tas_board_pilot':'tas_board_rt02_test';
    const row=(await c.query('SELECT mode FROM '+schema+'.writer_fence WHERE singleton=true FOR SHARE')).rows[0];
    if(row?.mode!=='socketio')throw new Error('WRITER_FENCED');
  };
  const checkScope = s => {
    if (!s || !valid(s.workspace) || !valid(s.board) || (workspace && s.workspace !== workspace))
      throw new Error('Invalid scope');
    return [s.workspace,s.board];
  };
  const dto = r => ({ workspace:r.workspace,board:r.board,user:r.actor,messageId:r.message_id,
    seq:r.seq,ciphertext:r.ciphertext.toString('base64'),iv:r.iv.toString('base64'),...(r.file_ids?.length?{fileIds:r.file_ids}:{}) });
  const digest=(ciphertext,iv,refs)=>createHash('sha256').update(iv).update(String(ciphertext.length)+':').update(ciphertext).update(JSON.stringify(refs)).digest('hex');
  const checkpointDto=r=>r?{...dto({...r,seq:r.base}),kind:'checkpoint'}:null;
  const fileDto=r=>({id:r.id,name:r.name,mimeType:r.mime_type,data:r.data,sha256:r.sha256,size:r.size,width:r.width,height:r.height,createdAt:r.created_at});
  return {
    async append(scope, { messageId, user, ciphertext, iv, fileIds }) {
      const refs=references(fileIds);
      const ids = checkScope(scope);
      if (!valid(messageId) || !valid(user) || !Buffer.isBuffer(ciphertext) || !ciphertext.length
          || ciphertext.length > 262144 || !Buffer.isBuffer(iv) || iv.length !== 12) throw new Error('Invalid frame');
      const c = await pool.connect();
      try {
        await c.query('BEGIN');await requireWriter(c);
        await c.query('INSERT INTO board_heads(workspace,board) VALUES($1,$2) ON CONFLICT DO NOTHING',ids);
        const h = (await c.query('SELECT revision,bytes FROM board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',ids)).rows[0];
        const old = (await c.query('SELECT * FROM board_frames WHERE workspace=$1 AND board=$2 AND actor=$3 AND message_id=$4',[...ids,user,messageId])).rows[0];
        if (old) {
          if (!old.ciphertext.equals(ciphertext) || !old.iv.equals(iv) || JSON.stringify(old.file_ids)!==JSON.stringify(refs)) throw new Error('Message ID payload conflict');
          await c.query('COMMIT'); return dto(old);
        }
        const receipt=(await c.query("SELECT seq,digest FROM board_receipts WHERE workspace=$1 AND board=$2 AND kind='frame' AND actor=$3 AND message_id=$4",[...ids,user,messageId])).rows[0];
        if(receipt){
          if(receipt.digest!==digest(ciphertext,iv,refs))throw new Error('Message ID payload conflict');
          await c.query('COMMIT');return dto({workspace:scope.workspace,board:scope.board,actor:user,message_id:messageId,seq:receipt.seq,ciphertext,iv,file_ids:refs});
        }
        if(refs.length && (await c.query('SELECT id FROM board_files WHERE workspace=$1 AND board=$2 AND id=ANY($3::text[])',[...ids,refs])).rowCount!==refs.length)throw new Error('Referenced files are not durable');
        if (h.revision >= 10000 || Number(h.bytes) + ciphertext.length > 33554432) throw new Error('Room quota exceeded');
        const row = (await c.query('INSERT INTO board_frames(workspace,board,seq,actor,message_id,ciphertext,iv,file_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING *',
          [...ids,h.revision+1,user,messageId,ciphertext,iv,JSON.stringify(refs)])).rows[0];
        await c.query('UPDATE board_heads SET revision=revision+1,bytes=bytes+$3 WHERE workspace=$1 AND board=$2',[...ids,ciphertext.length]);
        await c.query('COMMIT'); // Only a committed transaction can produce acknowledgement.
        return dto(row);
      } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    },
    async replay(scope, after=0, limit=10000) {
      if (!Number.isSafeInteger(after) || after<0 || !Number.isSafeInteger(limit) || limit<1 || limit>10000) throw new Error('Invalid replay cursor');
      return (await pool.query('SELECT * FROM board_frames WHERE workspace=$1 AND board=$2 AND seq>$3 ORDER BY seq LIMIT $4',[...checkScope(scope),after,limit])).rows.map(dto);
    },
    // Consistent checkpoint + tail view even when another writer compacts mid-read.
    async read(scope,after=0,limit=8) {
      const ids=checkScope(scope);
      if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>8)throw new Error('Invalid read cursor');
      const c=await pool.connect();
      try{
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const h=(await c.query('SELECT revision FROM board_heads WHERE workspace=$1 AND board=$2',ids)).rows[0];
        if(after>(h?.revision??0))throw new Error('Cursor beyond room head');
        const cp=(await c.query('SELECT * FROM board_checkpoints WHERE workspace=$1 AND board=$2 AND base>$3',[...ids,after])).rows[0];
        const rows=(await c.query('SELECT * FROM board_frames WHERE workspace=$1 AND board=$2 AND seq>$3 ORDER BY seq LIMIT $4',[...ids,cp?.base??after,limit])).rows;
        await c.query('COMMIT');return {checkpoint:checkpointDto(cp),frames:rows.map(dto),head:h?.revision??0,next:rows.at(-1)?.seq??cp?.base??after,more:rows.length===limit};
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    },
    async checkpoint(scope,{base,user,messageId,ciphertext,iv,fileIds}) {
      const ids=checkScope(scope),refs=references(fileIds);
      if(!Number.isSafeInteger(base)||base<1||!valid(user)||!valid(messageId)||!Buffer.isBuffer(ciphertext)||!ciphertext.length||ciphertext.length>2097152||!Buffer.isBuffer(iv)||iv.length!==12)throw new Error('Invalid checkpoint');
      const fingerprint=digest(ciphertext,iv,refs),c=await pool.connect();
      try{
        await c.query('BEGIN');await requireWriter(c);
        const h=(await c.query('SELECT revision,bytes FROM board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',ids)).rows[0];
        if(!h)throw new Error('Missing room');
        const prior=(await c.query("SELECT seq,digest FROM board_receipts WHERE workspace=$1 AND board=$2 AND kind='checkpoint' AND actor=$3 AND message_id=$4",[...ids,user,messageId])).rows[0];
        if(prior){if(prior.seq!==base||prior.digest!==fingerprint)throw new Error('Checkpoint ID payload conflict');await c.query('COMMIT');return {accepted:true,base,messageId};}
        const previous=(await c.query('SELECT base FROM board_checkpoints WHERE workspace=$1 AND board=$2',ids)).rows[0];
        if(base!==h.revision||base<=(previous?.base??0)){await c.query('COMMIT');return {accepted:false,head:h.revision};}
        if(refs.length&&(await c.query('SELECT id FROM board_files WHERE workspace=$1 AND board=$2 AND id=ANY($3::text[])',[...ids,refs])).rowCount!==refs.length)throw new Error('Checkpoint files are not durable');
        const frames=(await c.query('SELECT * FROM board_frames WHERE workspace=$1 AND board=$2 AND seq<=$3 ORDER BY seq',[...ids,base])).rows;
        for(const f of frames)await c.query("INSERT INTO board_receipts(workspace,board,kind,actor,message_id,seq,digest) VALUES($1,$2,'frame',$3,$4,$5,$6)",[...ids,f.actor,f.message_id,f.seq,digest(f.ciphertext,f.iv,f.file_ids)]);
        await c.query('INSERT INTO board_checkpoints(workspace,board,base,actor,message_id,ciphertext,iv,file_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT(workspace,board) DO UPDATE SET base=excluded.base,actor=excluded.actor,message_id=excluded.message_id,ciphertext=excluded.ciphertext,iv=excluded.iv,file_ids=excluded.file_ids',[...ids,base,user,messageId,ciphertext,iv,JSON.stringify(refs)]);
        await c.query("INSERT INTO board_receipts(workspace,board,kind,actor,message_id,seq,digest) VALUES($1,$2,'checkpoint',$3,$4,$5,$6)",[...ids,user,messageId,base,fingerprint]);
        await c.query('DELETE FROM board_frames WHERE workspace=$1 AND board=$2 AND seq<=$3',[...ids,base]);
        await c.query('UPDATE board_heads SET bytes=$3 WHERE workspace=$1 AND board=$2',[...ids,ciphertext.length]);
        // Test-only crash/failure barrier; the whole operation rolls back together.
        await beforeCheckpointCommit();await c.query('COMMIT');return {accepted:true,base,messageId};
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    },
    async putFile(scope,payload) {
      const ids=checkScope(scope),f=validateFile(payload);
      if(!validId(payload.user))throw new Error('Invalid file actor');
      const c=await pool.connect();
      try {
        await c.query('BEGIN');await requireWriter(c);
        await c.query('INSERT INTO board_heads(workspace,board) VALUES($1,$2) ON CONFLICT DO NOTHING',ids);
        await c.query('SELECT revision FROM board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',ids);
        const old=(await c.query('SELECT * FROM board_files WHERE workspace=$1 AND board=$2 AND id=$3',[...ids,f.id])).rows[0];
        if(old){if(old.sha256!==f.sha256||!old.data.equals(f.data)||old.name!==f.name||old.mime_type!==f.mimeType)throw new Error('Immutable file conflict');await c.query('COMMIT');return fileDto(old);}
        const q=(await c.query('SELECT count(*) AS count,coalesce(sum(size),0) AS bytes,coalesce(sum(pixels),0) AS pixels FROM board_files WHERE workspace=$1 AND board=$2',ids)).rows[0];
        if(Number(q.count)>=64||Number(q.bytes)+f.size>MAX_ROOM_FILE_BYTES||Number(q.pixels)+f.pixels>MAX_ROOM_PIXELS)throw new Error('Room file quota exceeded');
        const row=(await c.query('INSERT INTO board_files(workspace,board,id,actor,name,mime_type,data,sha256,size,width,height,pixels) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *',[...ids,f.id,payload.user,f.name,f.mimeType,f.data,f.sha256,f.size,f.width,f.height,f.pixels])).rows[0];
        await c.query('COMMIT');return fileDto(row);
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    },
    async getFile(scope,id) {
      if(!validId(id))throw new Error('Invalid file id');
      const r=(await pool.query('SELECT * FROM board_files WHERE workspace=$1 AND board=$2 AND id=$3',[...checkScope(scope),id])).rows[0];
      if(!r)return null;
      if(createHash('sha256').update(r.data).digest('hex')!==r.sha256)throw new Error('Corrupt stored file');
      return fileDto(r);
    },
    async close() { await pool.end(); },
  };
}
