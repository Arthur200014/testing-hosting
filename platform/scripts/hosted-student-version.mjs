// Hosted HTML gains environment-specific meta tags. Compare the unmodified
// invitation assets against this checkout and check both HTML entry points.
import {readFile} from 'node:fs/promises';

export async function hasInvitationRelease(hosted, teacherHtml) {
  if (!teacherHtml.includes('id="quickInviteDialog"')) return false;
  const get=path=>fetch(hosted+path,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  const student=await get('student.html');
  if (!student.ok) return false;
  const html=await student.text();
  if (!html.includes('id="inviteAccept"') || !html.includes('id="inviteLogin"') || html.includes('id="loginForm"')) return false;
  for (const asset of ['student-entry.mjs','teacher-quick-invite.mjs','class-invitation.css']) {
    const expected=await readFile(new URL('../'+asset,import.meta.url));
    const reply=await get(asset);
    if (!reply.ok || !expected.equals(Buffer.from(await reply.arrayBuffer()))) return false;
  }
  return true;
}

export async function waitForInvitationRelease(hosted) {
  for (let attempt=0;attempt<12;attempt++) {
    try {
      const teacher=await fetch(hosted+'teacher.html',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
      if (teacher.ok && await hasInvitationRelease(hosted,await teacher.text())) return true;
    } catch { /* Hosting may be between releases. No synthetic data yet. */ }
    if (attempt<11) await new Promise(resolve=>setTimeout(resolve,5000));
  }
  return false;
}
