// Fresh synthetic pupils only. Keep the actual user step as browser input.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

export function pupilCredentials() {
  return {login:'test_'+randomBytes(8).toString('hex'),password:'Test-9!'+randomBytes(16).toString('hex')};
}

export async function registerPupil(call, token, classId, membershipId) {
  const route=membershipId?'teacher/groups':'teacher/classes';
  const item=(await call(route,token)).find(c=>c.id===classId);
  assert.ok(item,'Expected a synthetic class');
  const invitation=await call(route+'/'+classId+'/invitation',token,{
    expectedRevision:item.revision,quickLink:true,...(membershipId?{membershipId}:{})
  });
  const credentials=pupilCredentials();
  const result=await call('student-invitations/register',null,{code:invitation.code,...credentials,persistent:false});
  assert.equal(result.classId,classId);
  assert.equal(result.status,membershipId?'approved':'accepted');
  return {credentials,session:result.session};
}

export async function loginPupil(page, credentials, {api,retryRateLimit=false}={}) {
  const login=async()=>{
    await page.locator('#inviteLogin').fill(credentials.login);
    await page.locator('#invitePassword').fill(credentials.password);
    const path='/api/v1/student-sessions/login';
    const response=page.waitForResponse(r=>r.request().method()==='POST' &&
      (api?r.url()===api+path:r.url().endsWith(path)));
    await page.locator('#inviteSubmit').click();
    return response;
  };
  let reply=await login();
  if (retryRateLimit && reply.status()===429) {
    const retry=Number(reply.headers()['retry-after']);
    await page.waitForTimeout((Number.isFinite(retry)&&retry>0?Math.min(retry,60):60)*1000);
    reply=await login();
  }
  assert.equal(reply.status(),200,'Student login by password');
  return reply.json();
}
