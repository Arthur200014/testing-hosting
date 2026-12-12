import { readFileSync, writeFileSync } from 'node:fs';
function generateWriteClient(read,doc){
 const own=doc.components.schemas,readSchemas=read.components.schemas,all={...own},external=new Set();
 function visit(s){if(!s||typeof s!=="object")return;if(s.$ref){const n=s.$ref.split("/").pop();if(!all[n]){if(!readSchemas[n])throw Error("Unknown schema "+n);all[n]=readSchemas[n];external.add(n);visit(all[n]);}return;}for(const v of Object.values(s))visit(v);}
 for(const s of Object.values(own))visit(s);visit(doc.paths);
 function ts(s){if(s.$ref)return s.$ref.split("/").pop();if(s.const!==undefined)return JSON.stringify(s.const);if(s.enum)return s.enum.map(v=>JSON.stringify(v)).join(" | ");if(s.anyOf)return s.anyOf.map(ts).join(" | ");if(s.type==="integer"||s.type==="number")return "number";if(s.type==="array")return "Array<"+ts(s.items)+">";if(["string","boolean","null"].includes(s.type))return s.type;throw Error("Unknown schema "+JSON.stringify(s));}
 const lines=["// Generated from teacher-write.openapi.json by generate-write-client.mjs. Do not edit.","import { TasApiError, TasContractError } from './teacher-read.generated';","import type { TasReadClientOptions, "+[...external].sort().join(", ")+" } from './teacher-read.generated';",""];
 for(const [name,s] of Object.entries(own))lines.push("export interface "+name+" {",...Object.entries(s.properties).map(([k,v])=>"  "+k+(s.required.includes(k)?"":"?")+": "+ts(v)+";"),"}","");
 lines.push(`type Schema = { "x-tas-clr-type"?: string; type?: string; format?: string; const?: string; enum?: readonly string[]; $ref?: string; anyOf?: readonly Schema[]; items?: Schema; properties?: Readonly<Record<string, Schema>>; required?: readonly string[] };
const schemas: Readonly<Record<string, Schema>> = ${JSON.stringify(all,null,2)};
function matches(value: unknown, schema: Schema, strict = false): boolean {
  if (schema.$ref) { const target = schemas[schema.$ref.split("/").pop() ?? ""]; return !!target && matches(value,target,strict); }
  if (schema.anyOf) return schema.anyOf.some(s => matches(value,s,strict));
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.some(v => v === value)) return false;
  switch (schema.type) {
    case "null": return value === null;
    case "boolean": return typeof value === "boolean";
    case "integer": return typeof value === "number" && Number.isInteger(value) && (schema.format !== "int32" || (value >= -2147483648 && value <= 2147483647)) && (schema.format !== "int64" || Number.isSafeInteger(value));
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "string": return typeof value === "string" && (schema.format !== "uuid" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) && (schema.format !== "date-time" || (value.includes("T") && Number.isFinite(Date.parse(value)))) && (schema.format !== "date" || (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value));
    case "array": return Array.isArray(value) && !!schema.items && value.every(v => matches(v,schema.items!,strict));
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const row = value as Record<string,unknown>, props=schema.properties ?? {};
      return (schema.required ?? []).every(k => Object.hasOwn(row,k) && row[k] !== undefined) &&
        (!strict || Object.keys(row).every(k => Object.hasOwn(props,k))) &&
        Object.entries(props).every(([k,s]) => !Object.hasOwn(row,k) || (row[k] === undefined && !(schema.required ?? []).includes(k)) || matches(row[k],s,strict));
    }
    default: return false;
  }
}
export class TasWriteClient {
  private readonly origin: string;
  private readonly fetcher: typeof globalThis.fetch;
  constructor(private readonly options: TasReadClientOptions) {
    const url=new URL(options.origin);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost","127.0.0.1","[::1]"].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid TAS API origin");
    this.origin=url.origin; this.fetcher=options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  private async write<T>(path:string,method:string,body:unknown,request:Schema|null,responses:Readonly<Record<string,Schema|null>>,signal?:AbortSignal):Promise<T> {
    if(request ? !matches(body,request,true) : body!==undefined) throw new TasContractError();
    const token=this.options.getToken(); if(!token) throw new TasApiError(401);
    const headers:Record<string,string>={Authorization:"Bearer "+token,Accept:"application/json"};
    if(request)headers["Content-Type"]="application/json";
    const response=await this.fetcher(new URL(path,this.origin),{method,headers,body:request?JSON.stringify(body):undefined,cache:"no-store",credentials:"omit",redirect:"error",signal});
    if(!response.ok) throw new TasApiError(response.status);
    if(!Object.hasOwn(responses,String(response.status))) throw new TasContractError();
    const schema=responses[String(response.status)];
    let value:unknown=null;
    if(schema){try{value=await response.json();}catch{throw new TasContractError();}if(!matches(value,schema))throw new TasContractError();}
    return {status:response.status,body:value} as T;
  }`);
 for(const [path,methods] of Object.entries(doc.paths))for(const [method,op] of Object.entries(methods)){
  const parameters=op.parameters??[],request=op.requestBody?.content?.["application/json"]?.schema??null;
  if(!["post","patch","put","delete"].includes(method)||parameters.some(p=>p.in!=="path"||!p.required||!/^[A-Za-z][A-Za-z0-9]*$/.test(p.name)))throw Error("Unsupported write "+op.operationId);
  let pathExpr=JSON.stringify(path);if(parameters.length){let template=path;for(const p of parameters)template=template.replace("{"+p.name+"}","${encodeURIComponent("+p.name+")}");pathExpr="`"+template+"`";}
  const args=[...parameters.map(p=>p.name+": "+ts(p.schema)),...(request?["body: "+ts(request)]:[]),"signal?: AbortSignal"];
  const statuses=Object.entries(op.responses).filter(([n])=>/^2\d\d$/.test(n)).map(([n,r])=>[n,r.content?.["application/json"]?.schema??null]);
  if(!statuses.length||statuses.some(([n,s])=>n==="204"?s!==null:s===null))throw Error("Missing success schema "+op.operationId);
  const result=statuses.map(([n,s])=>"{ status: "+n+"; body: "+(s?ts(s):"null")+" }").join(" | ");
  lines.push("  "+op.operationId+"("+args.join(", ")+"): Promise<"+result+"> {");
  for(const p of parameters)lines.push("    if (!matches("+p.name+", "+JSON.stringify(p.schema)+")) throw new TasContractError();");
  lines.push("    return this.write<"+result+">("+pathExpr+", "+JSON.stringify(method.toUpperCase())+", "+(request?"body":"undefined")+", "+JSON.stringify(request)+", "+JSON.stringify(Object.fromEntries(statuses))+", signal);","  }");
 }
 lines.push("}","");return lines.join("\n");
}
const read = new URL('../tests/Platform.Api.IntegrationTests/Contracts/teacher-read.openapi.json',import.meta.url);
const source = new URL('../tests/Platform.Api.IntegrationTests/Contracts/teacher-write.openapi.json',import.meta.url);
const target = new URL('./teacher-write.generated.ts',import.meta.url);
const output = generateWriteClient(JSON.parse(readFileSync(read,'utf8')),JSON.parse(readFileSync(source,'utf8')));
if(process.argv.includes('--check')){if(readFileSync(target,'utf8')!==output)throw new Error('Generated write client is stale');}else writeFileSync(target,output);
