-- Tasks store fixture at schema v1, made by the T2 code (2026-12).
-- Do not edit: later schema steps must open this file without losing data.
PRAGMA user_version = 1;
CREATE TABLE todo_projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT,
    icon TEXT,
    parent_project_id TEXT,
    board_mode TEXT NOT NULL DEFAULT 'status',
    sort_key TEXT NOT NULL,
    is_inbox INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
CREATE TABLE todo_board_columns (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES todo_projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sort_key TEXT NOT NULL,
    maps_to_status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
CREATE TABLE todo_priority_levels (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    rank INTEGER NOT NULL,
    color TEXT,
    is_default INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
CREATE TABLE todo_series (
    id TEXT PRIMARY KEY,
    rule TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'schedule',
    notes TEXT,
    paused_at INTEGER,
    ended_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
CREATE TABLE todo_tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES todo_projects(id),
    parent_id TEXT,
    title TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'todo',
    board_column_id TEXT,
    priority_level_id TEXT,
    someday INTEGER NOT NULL DEFAULT 0,
    do_on TEXT,
    due_on TEXT,
    due_at INTEGER,
    estimate_minutes INTEGER,
    series_id TEXT,
    occurrence_on TEXT,
    sort_key TEXT NOT NULL,
    board_sort_key TEXT,
    collapsed INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    source TEXT NOT NULL DEFAULT 'chat',
    created_by TEXT NOT NULL DEFAULT 'guardian',
    origin_conversation_id TEXT,
    on_complete TEXT,
    deleted_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
CREATE TABLE todo_task_links (
    id TEXT PRIMARY KEY,
    task_id TEXT,
    series_id TEXT,
    kind TEXT NOT NULL,
    provider TEXT,
    external_id TEXT,
    thread_id TEXT,
    account TEXT,
    url TEXT,
    title TEXT,
    meta TEXT,
    attachment_id TEXT,
    created_at INTEGER NOT NULL
  );
CREATE TABLE todo_time_blocks (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES todo_tasks(id) ON DELETE CASCADE,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    calendar_provider TEXT,
    calendar_id TEXT,
    calendar_event_id TEXT,
    state TEXT NOT NULL DEFAULT 'planned',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
CREATE TABLE todo_labels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT,
    created_at INTEGER NOT NULL
  );
CREATE TABLE todo_task_labels (
    task_id TEXT NOT NULL REFERENCES todo_tasks(id) ON DELETE CASCADE,
    label_id TEXT NOT NULL REFERENCES todo_labels(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
  );
CREATE TABLE todo_events (
    id TEXT PRIMARY KEY,
    task_id TEXT,
    series_id TEXT,
    kind TEXT NOT NULL,
    actor TEXT NOT NULL,
    conversation_id TEXT,
    data TEXT,
    created_at INTEGER NOT NULL
  );
CREATE TABLE todo_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
CREATE INDEX idx_todo_projects_sort ON todo_projects (sort_key);
CREATE INDEX idx_todo_board_columns_project ON todo_board_columns (project_id);
CREATE INDEX idx_todo_tasks_tree ON todo_tasks (project_id, parent_id, sort_key);
CREATE INDEX idx_todo_tasks_do_on ON todo_tasks (do_on);
CREATE INDEX idx_todo_tasks_due_on ON todo_tasks (due_on);
CREATE INDEX idx_todo_tasks_series ON todo_tasks (series_id, occurrence_on);
CREATE INDEX idx_todo_tasks_origin_conversation ON todo_tasks (origin_conversation_id);
CREATE INDEX idx_todo_task_links_task ON todo_task_links (task_id);
CREATE INDEX idx_todo_task_links_series ON todo_task_links (series_id);
CREATE INDEX idx_todo_time_blocks_task ON todo_time_blocks (task_id);
CREATE INDEX idx_todo_events_task ON todo_events (task_id);
CREATE INDEX idx_todo_events_created ON todo_events (created_at);
INSERT INTO todo_projects (id, name, color, icon, parent_project_id, board_mode, sort_key, is_inbox, archived_at, created_at, updated_at) VALUES ('prj_01M8RGR080BB4KBDTKTAP5J96E', 'Inbox', NULL, NULL, NULL, 'status', 'V', 1, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_projects (id, name, color, icon, parent_project_id, board_mode, sort_key, is_inbox, archived_at, created_at, updated_at) VALUES ('prj_01M8RGR080BFQ491YK0CT0SF0F', 'Website', '#3366ff', NULL, NULL, 'status', 'l', 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_priority_levels (id, key, name, rank, color, is_default, archived_at, created_at, updated_at) VALUES ('prl_01M8RGR080QKY5WDWJZSQQXPMF', 'high', 'High', 0, '#E5484D', 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_priority_levels (id, key, name, rank, color, is_default, archived_at, created_at, updated_at) VALUES ('prl_01M8RGR0802VQWGZ5D5QD06PK8', 'medium', 'Medium', 1, '#F5A524', 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_priority_levels (id, key, name, rank, color, is_default, archived_at, created_at, updated_at) VALUES ('prl_01M8RGR080FJ6VG4WF3QK83WD2', 'low', 'Low', 2, '#8B8D98', 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_priority_levels (id, key, name, rank, color, is_default, archived_at, created_at, updated_at) VALUES ('prl_01M8RGR080HSNR6GK4HNG41G3Y', 'asap', 'ASAP', 0, NULL, 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_priority_levels (id, key, name, rank, color, is_default, archived_at, created_at, updated_at) VALUES ('prl_01M8RGR080Z7KQ9NQ1DPYAVRB1', 'next', 'NEXT', 1, NULL, 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_priority_levels (id, key, name, rank, color, is_default, archived_at, created_at, updated_at) VALUES ('prl_01M8RGR080DZBKSH6Q0MEXWYRX', 'norm', 'NORM', 2, NULL, 0, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_series (id, rule, mode, notes, paused_at, ended_at, created_at, updated_at) VALUES ('srs_01M8RGR080V60ERWD7WKWT1EX1', 'FREQ=WEEKLY;BYDAY=TU', 'schedule', 'Look at the inbox', NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR080A9ECZ32VC45D5NHW', 'prj_01M8RGR080BFQ491YK0CT0SF0F', NULL, 'Launch site', 'Keep it simple', 'todo', NULL, 'prl_01M8RGR080HSNR6GK4HNG41G3Y', 0, NULL, '2026-12-10', NULL, 120, NULL, NULL, 'V', NULL, 1, NULL, 'chat', 'assistant', 'conv-fixture', NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR08076FBBXSGRRNR6P00', 'prj_01M8RGR080BFQ491YK0CT0SF0F', 'tsk_01M8RGR080A9ECZ32VC45D5NHW', 'Write copy', NULL, 'todo', NULL, NULL, 0, NULL, NULL, NULL, 60, NULL, NULL, 'V', NULL, 0, NULL, 'chat', 'assistant', 'conv-fixture', NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR080P4MM1XN2NAN2R5MA', 'prj_01M8RGR080BFQ491YK0CT0SF0F', 'tsk_01M8RGR080A9ECZ32VC45D5NHW', 'Client review', NULL, 'waiting', NULL, NULL, 0, NULL, NULL, NULL, NULL, NULL, NULL, 'l', NULL, 0, NULL, 'chat', 'assistant', 'conv-fixture', NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR0805T3AES83MEXZZJYS', 'prj_01M8RGR080BB4KBDTKTAP5J96E', NULL, 'Weekly review', NULL, 'todo', NULL, NULL, 0, '2026-12-01', NULL, NULL, NULL, 'srs_01M8RGR080V60ERWD7WKWT1EX1', '2026-12-01', 'V', NULL, 0, NULL, 'ui', 'guardian', NULL, NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR080ZWRD7VA60351KA11', 'prj_01M8RGR080BB4KBDTKTAP5J96E', NULL, 'Idea: newsletter', NULL, 'todo', NULL, NULL, 1, NULL, NULL, NULL, NULL, NULL, NULL, 'l', NULL, 0, NULL, 'ui', 'guardian', NULL, NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR08083WTQRCWGV40EZEV', 'prj_01M8RGR080BB4KBDTKTAP5J96E', NULL, 'Buy milk', NULL, 'todo', NULL, NULL, 0, NULL, NULL, NULL, NULL, NULL, NULL, 't', NULL, 0, NULL, 'ui', 'guardian', NULL, NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_tasks (id, project_id, parent_id, title, notes, status, board_column_id, priority_level_id, someday, do_on, due_on, due_at, estimate_minutes, series_id, occurrence_on, sort_key, board_sort_key, collapsed, completed_at, source, created_by, origin_conversation_id, on_complete, deleted_at, created_at, updated_at) VALUES ('tsk_01M8RGR0809PN4XN673VS13H75', 'prj_01M8RGR080BFQ491YK0CT0SF0F', NULL, 'Pick a domain', NULL, 'done', NULL, NULL, 0, '2026-11-30', NULL, NULL, NULL, NULL, NULL, 'l', NULL, 0, 1796119200000, 'ui', 'guardian', NULL, NULL, NULL, 1796119200000, 1796119200000);
INSERT INTO todo_task_links (id, task_id, series_id, kind, provider, external_id, thread_id, account, url, title, meta, attachment_id, created_at) VALUES ('tln_01M8RGR080M3PD5G7Z1K55WAVZ', 'tsk_01M8RGR080A9ECZ32VC45D5NHW', NULL, 'url', NULL, NULL, NULL, NULL, 'https://example.com/brief', 'Brief', NULL, NULL, 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR080ZRVFP3JTB8AC10Q3', NULL, NULL, 'priority_scale_changed', 'guardian', NULL, '{"source":"ui","levels":["asap","next","norm"]}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR080AXP1P6QP9M8DYYKZ', 'tsk_01M8RGR080A9ECZ32VC45D5NHW', NULL, 'created', 'assistant', 'conv-fixture', '{"source":"chat","title":"Launch site"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR08081RAW09WHCA5E3VE', 'tsk_01M8RGR08076FBBXSGRRNR6P00', NULL, 'created', 'assistant', 'conv-fixture', '{"source":"chat","title":"Write copy"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR0806JPYPZHT29H415RS', 'tsk_01M8RGR080P4MM1XN2NAN2R5MA', NULL, 'created', 'assistant', 'conv-fixture', '{"source":"chat","title":"Client review"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR080908AP329V6RZJP72', 'tsk_01M8RGR0805T3AES83MEXZZJYS', 'srs_01M8RGR080V60ERWD7WKWT1EX1', 'created', 'guardian', NULL, '{"source":"ui","title":"Weekly review"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR080SYRXHSRDJ9TCQ8R3', 'tsk_01M8RGR080ZWRD7VA60351KA11', NULL, 'created', 'guardian', NULL, '{"source":"ui","title":"Idea: newsletter"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR08085V43W2E1WSQ59XA', 'tsk_01M8RGR08083WTQRCWGV40EZEV', NULL, 'created', 'guardian', NULL, '{"source":"ui","title":"Buy milk"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR08011CNAMYM3T8YGTZN', 'tsk_01M8RGR0809PN4XN673VS13H75', NULL, 'created', 'guardian', NULL, '{"source":"ui","title":"Pick a domain"}', 1796119200000);
INSERT INTO todo_events (id, task_id, series_id, kind, actor, conversation_id, data, created_at) VALUES ('tev_01M8RGR080E0N85JN6PMZQM7GZ', 'tsk_01M8RGR0809PN4XN673VS13H75', NULL, 'completed', 'guardian', NULL, '{"source":"ui"}', 1796119200000);
INSERT INTO todo_settings (key, value) VALUES ('seeded', '1');
INSERT INTO todo_settings (key, value) VALUES ('day_start_hour', '5');
