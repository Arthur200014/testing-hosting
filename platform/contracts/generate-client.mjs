import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
function generateClient(doc){
 const lines=["// Generated from teacher-read.openapi.json by generate-client.mjs. Do not edit.",""];
 function ts(s){if(s.const!==undefined)return JSON.stringify(s.const);if(s.$ref)return s.$ref.split("/").pop();if(s.anyOf)return s.anyOf.map(ts).join(" | ");switch(s.type){case "string":case "boolean":case "null":return s.type;case "integer":case "number":return "number";case "array":return "Array<"+ts(s.items)+">";default:throw new Error("Unsupported schema "+JSON.stringify(s));}}
 for(const [name,s] of Object.entries(doc.components.schemas)){lines.push("export interface "+name+" {",...Object.entries(s.properties).map(([k,v])=>"  "+k+(s.required.includes(k)?"":"?")+": "+ts(v)+";"),"}","");}
 lines.push(`export class TasApiError extends Error {
  constructor(public readonly status: number) { super("TAS API request failed (" + status + ")"); this.name = "TasApiError"; }
}
export class TasContractError extends Error {
  constructor() { super("Incompatible TAS API response"); this.name = "TasContractError"; }
}
type Schema = { const?: string; type?: string; format?: string; $ref?: string; anyOf?: readonly Schema[]; items?: Schema; properties?: Readonly<Record<string, Schema>>; required?: readonly string[] };
const schemas: Readonly<Record<string, Schema>> = ${JSON.stringify(doc.components.schemas,null,2)};
function matches(value: unknown, schema: Schema): boolean {
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.$ref) { const target = schemas[schema.$ref.split("/").pop() ?? ""]; return !!target && matches(value, target); }
  if (schema.anyOf) return schema.anyOf.some(s => matches(value, s));
  switch (schema.type) {
    case "null": return value === null;
    case "string": return typeof value === "string" && (schema.format !== "uuid" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) && (schema.format !== "date-time" || (value.includes("T") && Number.isFinite(Date.parse(value)))) && (schema.format !== "date" || (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value));
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value) && (schema.format !== "int32" || (value >= -2147483648 && value <= 2147483647)) && (schema.format !== "int64" || Number.isSafeInteger(value));
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "array": return Array.isArray(value) && !!schema.items && value.every(v => matches(v, schema.items!));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const row = value as Record<string, unknown>;
      return (schema.required ?? []).every(k => Object.hasOwn(row,k)) &&
        Object.entries(schema.properties ?? {}).every(([k,s]) => !Object.hasOwn(row,k) || matches(row[k],s));
    }
    default: return false;
  }
}
export interface TasReadClientOptions {
  /** Trusted configured origin, not user-provided or returned by an API. */
  origin: string;
  getToken: () => string | null;
  fetch?: typeof globalThis.fetch;
}
export class TasReadClient {
  private readonly origin: string;
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: TasReadClientOptions) {
    const url = new URL(options.origin);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid TAS API origin");
    this.origin = url.origin;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  private async read<T>(path: string, schema: Schema, signal?: AbortSignal): Promise<T> {
    const token = this.options.getToken();
    if (!token) throw new TasApiError(401);
    const response = await this.fetcher(new URL(path,this.origin), { method: "GET", headers: { Authorization: "Bearer " + token, Accept: "application/json" }, cache: "no-store", credentials: "omit", redirect: "error", signal });
    if (!response.ok) throw new TasApiError(response.status);
    let value: unknown;
    try { value = await response.json(); } catch { throw new TasContractError(); }
    if (!matches(value,schema)) throw new TasContractError();
    return value as T;
  }`);
 for(const [path,item] of Object.entries(doc.paths)){
  const get=item.get;
  const operations=get["x-tas-client-operations"]??[{operationId:get.operationId,schema:get.responses["200"].content["application/json"].schema,parameters:get.parameters??[],fixedQuery:{}}];
  for(const op of operations){
   const s=op.schema,parameters=op.parameters??[],fixed=op.fixedQuery??{};
   const pathParams=parameters.filter(p=>p.in==="path");
   const queries=parameters.filter(p=>p.in==="query");
   const validName=n=>/^[A-Za-z][A-Za-z0-9]*$/.test(n);
   if(pathParams.length>1||pathParams.length+queries.length!==parameters.length||
      pathParams.some(p=>!p.required||p.schema?.type!=="string"||p.schema.format!=="uuid")||
      queries.some(p=>!["string","integer","boolean"].includes(p.schema?.type)||!validName(p.name))||
      Object.entries(fixed).some(([k,v])=>!validName(k)||typeof v!=="string")||
      new Set([...queries.map(p=>p.name),...Object.keys(fixed)]).size!==queries.length+Object.keys(fixed).length)
     throw new Error("Unsupported operation parameters: "+op.operationId);
   const param=pathParams[0];let expression=JSON.stringify(path);let args="signal?: AbortSignal";
   if(queries.length)args="query: { "+queries.map(p=>p.name+(p.required?": ":"?: ")+ts(p.schema)+";").join(" ")+" }"+(queries.some(p=>p.required)?"":" = {}")+", "+args;
   if(param){args=param.name+": string, "+args;expression="`"+path.replace("{"+param.name+"}","${encodeURIComponent("+param.name+")}")+"`";}
   lines.push("  "+op.operationId+"("+args+"): Promise<"+ts(s)+"> {",...(param?["    if (!matches("+param.name+", { type: \"string\", format: \"uuid\" })) throw new TasContractError();"]:[]));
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
 lines.push("}","");return lines.join("\n");
}
const source = new URL('../tests/Platform.Api.IntegrationTests/Contracts/teacher-read.openapi.json',import.meta.url);
const target = new URL('./teacher-read.generated.ts',import.meta.url);
const generated = generateClient(JSON.parse(readFileSync(source,'utf8')));
if(process.argv.includes('--check')) { if(readFileSync(target,'utf8')!==generated) throw new Error('Generated client is stale'); }
else writeFileSync(target,generated);
