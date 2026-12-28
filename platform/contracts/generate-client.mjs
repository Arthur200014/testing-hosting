import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Preserve every schema field while sharing identical, immutable scalar leaves.
// The cabinet validates and projects these as data; it never mutates them.
const sharedLeaves = {
 schemaString: {type:"string"},
 schemaUuid: {type:"string",format:"uuid"},
 schemaNull: {type:"null"},
 schemaInt32: {type:"integer",format:"int32"},
 schemaDateTime: {type:"string",format:"date-time"},
 schemaBoolean: {type:"boolean"},
 schemaDate: {type:"string",format:"date"},
};
function emitSchemas(value, depth=0){
 const indent="  ".repeat(depth), next=indent+"  ";
 if(Array.isArray(value))return value.length?"[\n"+value.map(v=>next+emitSchemas(v,depth+1)).join(",\n")+"\n"+indent+"]":"[]";
 if(value&&typeof value==="object"){
  const entries=Object.entries(value);
  const shared=Object.entries(sharedLeaves).find(([,leaf])=>entries.length===Object.keys(leaf).length&&entries.every(([key,val])=>Object.hasOwn(leaf,key)&&leaf[key]===val));
  if(shared)return shared[0];
  return entries.length?"{\n"+entries.map(([key,val])=>next+JSON.stringify(key)+": "+emitSchemas(val,depth+1)).join(",\n")+"\n"+indent+"}":"{}";
 }
 return JSON.stringify(value);
}
function generateClient(doc){
 const studentReadPath="/api/v1/homework/native/assignments",studentWritePath="/api/v1/homework/native/submissions";
 const lines=["// Generated from teacher-read.openapi.json by generate-client.mjs. Do not edit.",""];
 function ts(s){if(s.const!==undefined)return JSON.stringify(s.const);if(s.enum)return s.enum.map(v=>JSON.stringify(v)).join(" | ");if(s.$ref)return s.$ref.split("/").pop();if(s.anyOf)return s.anyOf.map(ts).join(" | ");switch(s.type){case "string":case "boolean":case "null":return s.type;case "integer":case "number":return "number";case "array":return "Array<"+ts(s.items)+">";default:throw new Error("Unsupported schema "+JSON.stringify(s));}}
 for(const [name,s] of Object.entries(doc.components.schemas)){lines.push("export interface "+name+" {",...Object.entries(s.properties).map(([k,v])=>"  "+k+(s.required.includes(k)?"":"?")+": "+ts(v)+";"),"}","");}
 lines.push(`export class TasApiError extends Error {
  constructor(public readonly status: number) { super("TAS API request failed (" + status + ")"); this.name = "TasApiError"; }
}
export class TasContractError extends Error {
  constructor() { super("Incompatible TAS API response"); this.name = "TasContractError"; }
}
type Schema = { description?: string; const?: string; enum?: readonly (string | number)[]; pattern?: string; minimum?: number; maximum?: number; minItems?: number; maxItems?: number; default?: boolean | number; type?: string; format?: string; $ref?: string; anyOf?: readonly Schema[]; items?: Schema; properties?: Readonly<Record<string, Schema>>; required?: readonly string[] };
${Object.entries(sharedLeaves).map(([name,value])=>`const ${name}: Schema = Object.freeze(${JSON.stringify(value)});`).join("\n")}
const schemas: Readonly<Record<string, Schema>> = ${emitSchemas(doc.components.schemas)};
function matches(value: unknown, schema: Schema): boolean {
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.some(item => item === value)) return false;
  if (schema.$ref) { const target = schemas[schema.$ref.split("/").pop() ?? ""]; return !!target && matches(value, target); }
  if (schema.anyOf) return schema.anyOf.some(s => matches(value, s));
  switch (schema.type) {
    case "null": return value === null;
    case "string": return typeof value === "string" && (!schema.pattern || new RegExp(schema.pattern).test(value)) && (schema.format !== "uuid" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) && (schema.format !== "date-time" || (value.includes("T") && Number.isFinite(Date.parse(value)))) && (schema.format !== "date" || (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value));
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value) && (schema.format !== "int32" || (value >= -2147483648 && value <= 2147483647)) && (schema.format !== "int64" || Number.isSafeInteger(value)) && (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum);
    case "number": return typeof value === "number" && Number.isFinite(value) && (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum);
    case "array": return Array.isArray(value) && !!schema.items && (schema.minItems === undefined || value.length >= schema.minItems) && (schema.maxItems === undefined || value.length <= schema.maxItems) && value.every(v => matches(v, schema.items!));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const row = value as Record<string, unknown>;
      return (schema.required ?? []).every(k => Object.hasOwn(row,k)) &&
        Object.entries(schema.properties ?? {}).every(([k,s]) => !Object.hasOwn(row,k) || matches(row[k],s));
    }
    default: return false;
  }
}
// Project only contract-declared own properties, including nested array items.
function requestBody(value: unknown, schema: Schema): unknown {
  if (value === null || value === undefined) return value;
  if (schema.$ref) return requestBody(value, schemas[schema.$ref.split("/").pop() ?? ""]);
  if (schema.anyOf) return requestBody(value, schema.anyOf[0]);
  if (schema.type === "object" && typeof value === "object" && !Array.isArray(value)) {
    const input = value as Record<string, unknown>;
    return Object.fromEntries(Object.entries(schema.properties ?? {}).flatMap(([key, field]) => {
      const val = Object.hasOwn(input,key) ? input[key] : undefined;
      return val === undefined ? [] : [[key, requestBody(val,field)]];
    }));
  }
  if (schema.type === "array" && Array.isArray(value) && schema.items)
    return Array.from(value, item => requestBody(item, schema.items!));
  return value;
}
export interface TasReadClientOptions {
  /** Trusted configured origin, not user-provided or returned by an API. */
  origin: string;
  getToken: () => string | null;
  fetch?: typeof globalThis.fetch;
}
class TasTransport {
  private readonly origin: string;
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: TasReadClientOptions) {
    const url = new URL(options.origin);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid TAS API origin");
    this.origin = url.origin;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  protected async request<T>(path: string, schema: Schema, signal?: AbortSignal, mutation?: { method: "PATCH" | "POST"; json: string; success: readonly number[] }): Promise<T> {
    const token = this.options.getToken();
    if (!token) throw new TasApiError(401);
    const headers: Record<string,string> = { Authorization: "Bearer " + token, Accept: "application/json" };
    if (mutation) headers["Content-Type"] = "application/json";
    const response = await this.fetcher(new URL(path,this.origin), {
      ...(mutation ? { method: mutation.method, body: mutation.json } : { method: "GET" }),
      headers, cache: "no-store", credentials: "omit", redirect: "error", signal
    });
    if (!response.ok || (mutation && !mutation.success.includes(response.status))) throw new TasApiError(response.status);
    let value: unknown;
    try { value = await response.json(); } catch { throw new TasContractError(); }
    if (!matches(value,schema)) throw new TasContractError();
    return value as T;
  }
}
export class TasReadClient extends TasTransport {
  private read<T>(path: string, schema: Schema, signal?: AbortSignal): Promise<T> {
    return this.request<T>(path, schema, signal);
  }`);
 for(const [path,item] of Object.entries(doc.paths)){
  const get=item.get;
  if(!get || path===studentReadPath) continue;
  const operations=get["x-tas-client-operations"]??[{operationId:get.operationId,schema:get.responses["200"].content["application/json"].schema,parameters:get.parameters??[],fixedQuery:{}}];
  for(const op of operations){
   const s=op.schema,parameters=op.parameters??[],fixed=op.fixedQuery??{};
   const pathParams=parameters.filter(p=>p.in==="path");
   const queries=parameters.filter(p=>p.in==="query");
   const validName=n=>/^[A-Za-z][A-Za-z0-9]*$/.test(n);
   const placeholders=[...path.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map(m=>m[1]);
   const uuidPath=p=>p.schema?.type==="string"&&p.schema.format==="uuid";
   const enumPath=p=>p.schema?.type==="string"&&Array.isArray(p.schema.enum)&&p.schema.enum.length>0&&
      p.schema.enum.every(v=>typeof v==="string"&&/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(v));
   if(pathParams.length+queries.length!==parameters.length||placeholders.length!==pathParams.length||
      new Set(placeholders).size!==pathParams.length||placeholders.some((name,index)=>pathParams[index].name!==name)||
      pathParams.some(p=>!p.required||(!uuidPath(p)&&!enumPath(p)))||
      queries.some(p=>!["string","integer","boolean"].includes(p.schema?.type)||!validName(p.name))||
      Object.entries(fixed).some(([k,v])=>!validName(k)||typeof v!=="string")||
      new Set([...queries.map(p=>p.name),...Object.keys(fixed)]).size!==queries.length+Object.keys(fixed).length)
     throw new Error("Unsupported operation parameters: "+op.operationId);
   let expression=JSON.stringify(path);let args="signal?: AbortSignal";
   if(queries.length)args="query: { "+queries.map(p=>p.name+(p.required?": ":"?: ")+ts(p.schema)+";").join(" ")+" }"+(queries.some(p=>p.required)?"":" = {}")+", "+args;
   if(pathParams.length){
    args=pathParams.map(p=>p.name+": "+ts(p.schema)).join(", ")+", "+args;
    expression="`"+path.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g,(_,name)=>"${encodeURIComponent("+name+")}")+"`";
   }
   lines.push("  "+op.operationId+"("+args+"): Promise<"+ts(s)+"> {",...pathParams.map(p=>
    "    if (!matches("+p.name+", "+(uuidPath(p)?'{ type: "string", format: "uuid" }':JSON.stringify(p.schema))+")) throw new TasContractError();"));
   if(queries.length||Object.keys(fixed).length){
    lines.push("    const params = new URLSearchParams();");
    for(const [name,value] of Object.entries(fixed))lines.push("    params.set("+JSON.stringify(name)+", "+JSON.stringify(value)+");");
    for(const p of queries){
     if(p.required)lines.push("    if (!matches(query."+p.name+", "+JSON.stringify(p.schema)+")) throw new TasContractError();","    params.set("+JSON.stringify(p.name)+", String(query."+p.name+"));");
     else lines.push("    if (query."+p.name+" !== undefined) {",
       "      if (!matches(query."+p.name+", "+JSON.stringify(p.schema)+")) throw new TasContractError();",
       "      params.set("+JSON.stringify(p.name)+", String(query."+p.name+"));",
       "    }");
    }
    lines.push("    const search = params.toString();");
    expression="("+expression+" + (search ? \"?\" + search : \"\"))";
   }
   lines.push("    return this.read<"+ts(s)+">("+expression+", "+JSON.stringify(s)+", signal);","  }");
  }
 }
 lines.push("}","");
 // Write operations stay off TasReadClient and never serialize arbitrary fields.
 const isStudent=(op)=>JSON.stringify(op.security)==='[{"studentBearer":[]}]';
 const clientWrites=new Set();
 const validWriteName=/^[A-Za-z][A-Za-z0-9]*$/;
 function writeMethods(student){
 for(const [path,item] of Object.entries(doc.paths)){
  for(const method of ["patch","post"]){
   const op=item[method]; if(!op||student!==isStudent(op)) continue;
   const input=op.requestBody?.content["application/json"].schema;
   const inputShape=input?.$ref?doc.components.schemas[input.$ref.split("/").pop()]:input;
   const success=Object.keys(op.responses).filter(status=>/^2[0-9]{2}$/.test(status));
   const output=op.responses[success[0]]?.content["application/json"].schema;
   const params=op.parameters??[];
   const placeholders=[...path.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map(m=>m[1]);
   const safePath=/^\/api\/v1\/teacher(?:\/(?:[A-Za-z][A-Za-z0-9-]*|\{[A-Za-z][A-Za-z0-9]*\}))+$/;
   if(!(student?method==="post"&&path===studentWritePath:safePath.test(path))||!validWriteName.test(op.operationId)||clientWrites.has(op.operationId)||
      !op.requestBody?.required||inputShape?.type!=="object"||!inputShape.properties||!output||
      placeholders.length!==params.length||new Set(placeholders).size!==params.length||
      placeholders.some((name,index)=>{
        const p=params[index]; return p.name!==name||p.in!=="path"||p.required!==true||p.schema?.type!=="string"||p.schema.format!=="uuid";
      })||success.some(code=>!["200","201"].includes(code)||JSON.stringify(op.responses[code].content?.["application/json"]?.schema)!==JSON.stringify(output)))
     throw new Error("Unsupported write operation: "+method+" "+path);
   clientWrites.add(op.operationId);
   const shape=input.$ref?ts(input):"{ "+Object.entries(input.properties).map(([k,v])=>k+(input.required.includes(k)?": ":"?: ")+ts(v)).join("; ")+" }";
   const args=[...placeholders.map(p=>p+": string"),"input: "+shape,"signal?: AbortSignal"].join(", ");
   const url=placeholders.length?"`"+path.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g,(_,p)=>"${encodeURIComponent("+p+")}")+"`":JSON.stringify(path);
   lines.push("  async "+op.operationId+"("+args+"): Promise<"+ts(output)+"> {",
     ...placeholders.map(p=>"    if (!matches("+p+", { type: \"string\", format: \"uuid\" })) throw new TasContractError();"),
     "    const schema = "+JSON.stringify(input)+";",
     "    const body = requestBody(input, schema);",
     "    if (!matches(body, schema)) throw new TypeError(\"Invalid TAS request body\");",
     ...(path===studentWritePath ? [
       "    const answerLength = typeof input.answer === \"string\" ? input.answer.trim().length : 0;",
       "    if (answerLength > 10000 || (answerLength === 0 && input.attachmentIds?.length !== 1)) throw new TypeError(\"Invalid TAS homework answer\");"
     ] : []),
     "    return this.request<"+ts(output)+">("+url+", "+JSON.stringify(output)+", signal, { method: "+JSON.stringify(method.toUpperCase())+", json: JSON.stringify(body), success: ["+success.join(", ")+"] });",
     "  }");
  }
 }
 }
 lines.push("export class TasWriteClient extends TasTransport {");
 writeMethods(false);
 lines.push("}","","export class TasStudentHomeworkClient extends TasTransport {");
 const studentList=doc.paths[studentReadPath]?.get;
 if(!studentList||!isStudent(studentList)||studentList.parameters?.length||!validWriteName.test(studentList.operationId))
  throw new Error("Unsupported student homework GET operation");
 const listSchema=studentList.responses["200"].content["application/json"].schema;
 lines.push("  "+studentList.operationId+"(signal?: AbortSignal): Promise<"+ts(listSchema)+"> {",
 "    return this.request<"+ts(listSchema)+">("+JSON.stringify(studentReadPath)+", "+JSON.stringify(listSchema)+", signal);","  }");
 writeMethods(true);
 lines.push("}","");return lines.join("\n");
}
const source = new URL('../tests/Platform.Api.IntegrationTests/Contracts/teacher-read.openapi.json',import.meta.url);
const target = new URL('./teacher-read.generated.ts',import.meta.url);
const generated = generateClient(JSON.parse(readFileSync(source,'utf8')));
if(process.argv.includes('--check')) { if(readFileSync(target,'utf8')!==generated) throw new Error('Generated client is stale'); }
else writeFileSync(target,generated);
