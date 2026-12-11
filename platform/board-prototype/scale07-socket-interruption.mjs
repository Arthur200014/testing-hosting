// Browser WebSocket.close only accepts 1000 or 3000–4999. 1001 is a
// protocol code, not a valid argument to the native browser close method.
const reason='isolated connection interruption';
const code=4001;
export async function closeBlockedRoomRoute(route){await route.close({code,reason});}
export async function closeRoomRoutes(routes){
  if(!Array.isArray(routes)||routes.length===0)throw Error('SOCKET_CONTROL_MISSING');
  // Close the actual peer first. Playwright forwards the peer's close to
  // the page; the explicit page close covers a concurrent local close.
  await Promise.all(routes.map(async({route,server})=>{
    await server.close({code,reason});
    await route.close({code,reason});
  }));
}
