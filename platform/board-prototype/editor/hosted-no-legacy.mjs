// Production bundle must not import or instantiate the isolated Socket.IO fixture.
export function io(){throw new Error('Legacy transport unavailable');}
