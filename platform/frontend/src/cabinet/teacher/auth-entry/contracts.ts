export type TeacherWorkspaceChoice={slug:string;role:'owner'|'teacher'};
export type SignInFields={email:string;password:string;workspace?:string};
export type SignupFields={email:string;password:string};
export type ClaimFields=SignupFields&{workspace:string;claimCode:string};
export type InviteFields=SignupFields&{workspace:string;code:string};

/** Adapt the already existing teacher-sessions request to this shape. */
export type TeacherLoginReply<S>=
  |{kind:'workspaces';rows:readonly TeacherWorkspaceChoice[]}
  |{kind:'session';session:S};
export type TeacherPublicWrite=
  |{path:'teacher-signups';body:SignupFields}
  |{path:'teacher-registrations';body:ClaimFields}
  |{path:'teacher-invitation-acceptance';body:InviteFields};

export type TeacherEntryOwner<S>=Readonly<{
  startTeacherSession:(fields:SignInFields)=>Promise<TeacherLoginReply<S>>;
  enterTeacherSession:(session:S)=>void|Promise<void>;
  publicWrite:(input:TeacherPublicWrite)=>Promise<void>;
}>;

export type TeacherAuthResult=
  |{kind:'cancelled'|'entered'}
  |{kind:'workspace-choices';rows:readonly TeacherWorkspaceChoice[]}
  |{kind:'show-login';email:string;message:string}
  |{kind:'error';message:string};
export type TeacherAuthActions=Readonly<{
  signIn:(input:SignInFields,active:()=>boolean)=>Promise<TeacherAuthResult>;
  register:(input:SignupFields,active:()=>boolean)=>Promise<TeacherAuthResult>;
  claim:(input:ClaimFields,active:()=>boolean)=>Promise<TeacherAuthResult>;
  acceptInvitation:(input:InviteFields,active:()=>boolean)=>Promise<TeacherAuthResult>;
}>;
