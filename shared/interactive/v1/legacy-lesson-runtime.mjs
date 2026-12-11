import {platformApi} from './platform-api.js';
import {createStudentJsonpTransport} from './realtime-auth.js';
import {createLessonResultDelivery,buildLessonResult,parseLegacyStudent,createLegacyLessonConnection,completedLessonRounds,finishLessonRound,activeLessonMembers,mutateLegacyLesson,subscribeLegacyLesson,lessonPlayerKey,claimLegacySeat,verifyStudentWithRetry} from './lesson-services.mjs';

// One page-facing entry point. The legacy transport is intentionally separate
// from the authenticated TAS channel; never fall back from TAS to GAS/Firebase.
export function createLegacyLessonRuntime({appId,appName,config,material,getItem,setItem,enabled=()=>true,api=platformApi}){
  const delivery=createLessonResultDelivery({key:appId+':pendingTestResults',savedKey:appId+':saved',api,getItem,setItem,enabled});
  const jsonp=createStudentJsonpTransport({api});
  const connection=createLegacyLessonConnection({config,appName,root:'sharedInteractives/'+appId+'/currentSession',enabled,
    load:()=>Promise.all([import('https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.18.0/firebase-database.js')])});
  let stop=null;
  const flush=()=>delivery.flush();
  return {
    start(){if(stop||!enabled())return;const timer=setInterval(flush,60000);window.addEventListener('online',flush);stop=()=>{clearInterval(timer);window.removeEventListener('online',flush);stop=null;};void flush();},
    dispose(){stop?.();},
    flush,
    connect:connection.connect,
    verifyTeacher(code){if(!enabled())return Promise.reject(Error('Legacy GAS disabled in TAS'));return api.verifyTeacher(code);},
    validateStudent(code){if(!enabled())return Promise.reject(Error('Legacy GAS disabled in TAS'));return jsonp({code,cacheBust:false,callbackNamePrefix:'egeKitchen',parseResponse:parseLegacyStudent});},
    result({role,person,playerKey,state,variant}){
      if(!enabled())return false;
      const payload=buildLessonResult({role,person,playerKey,state,material:{...material,...variant}});
      if(!payload)return false;const added=delivery.enqueue(payload);void flush();return added;
    },
    completedRounds:completedLessonRounds,finishRound:finishLessonRound,activeMembers:activeLessonMembers,
    mutate:mutateLegacyLesson,subscribe:subscribeLegacyLesson,playerKey:lessonPlayerKey,claimSeat:claimLegacySeat,verifyWithRetry:verifyStudentWithRetry
  };
}
