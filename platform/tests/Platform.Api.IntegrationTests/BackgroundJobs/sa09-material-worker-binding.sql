-- Same shape is provisioned only in an explicitly approved deployment. Runtime can read,
-- not change the binding. This fixture is not a startup migration or a production rollout.
CREATE TABLE tas_background_sa09.material_worker_bindings (
    deployment_id uuid NOT NULL CHECK (deployment_id <> '00000000-0000-0000-0000-000000000000'),
    workspace_id uuid NOT NULL CHECK (workspace_id <> '00000000-0000-0000-0000-000000000000'),
    object_origin text NOT NULL CHECK (char_length(object_origin) BETWEEN 9 AND 255),
    object_bucket text NOT NULL CHECK (char_length(object_bucket) BETWEEN 3 AND 63),
    object_region text NOT NULL CHECK (char_length(object_region) BETWEEN 3 AND 32),
    enabled boolean NOT NULL DEFAULT false,
    PRIMARY KEY (deployment_id, workspace_id)
);
