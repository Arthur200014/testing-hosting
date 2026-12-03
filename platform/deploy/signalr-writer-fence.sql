-- MANUAL, operator-approved only. Do not execute automatically or on CI production data.
-- Install after stopping all unfenced old writers and taking a verified backup.
-- The old deployed code must not be able to restart using its old credentials.
BEGIN;
CREATE TABLE tas_board_pilot.writer_fence (
  singleton boolean PRIMARY KEY CHECK(singleton),
  mode text NOT NULL CHECK(mode IN ('socketio','paused','signalr')),
  migrated boolean NOT NULL DEFAULT false,
  CHECK(NOT migrated OR mode <> 'socketio'),
  CHECK(mode <> 'signalr' OR migrated)
);
INSERT INTO tas_board_pilot.writer_fence(singleton,mode,migrated) VALUES(true,'socketio',false);
CREATE FUNCTION tas_board_pilot.enforce_forward_writer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'writer fence cannot be removed'; END IF;
  IF OLD.migrated AND (NOT NEW.migrated OR NEW.mode='socketio') THEN
    RAISE EXCEPTION 'Socket.IO return forbidden';
  END IF;
  IF OLD.mode='socketio' AND NEW.mode NOT IN ('socketio','paused') THEN
    RAISE EXCEPTION 'pause and drain old writer first';
  END IF;
  IF NEW.mode='signalr' THEN NEW.migrated=true; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER writer_fence_forward_only BEFORE UPDATE OR DELETE
ON tas_board_pilot.writer_fence FOR EACH ROW EXECUTE FUNCTION tas_board_pilot.enforce_forward_writer();
COMMIT;

-- Separate operator steps (never run together automatically):
-- UPDATE tas_board_pilot.writer_fence SET mode='paused' WHERE singleton AND mode='socketio';
-- Confirm row count = 1, all legacy connections drained, old binary stopped.
-- UPDATE tas_board_pilot.writer_fence SET mode='signalr' WHERE singleton AND mode='paused';
-- Confirm migrated=true. Configure BoardSignalR__HostedEnabled=true in the agreed deployment.
-- At failure pause/resume SignalR only. Restrict DDL/UPDATE/DELETE/TRUNCATE privileges to operator.
