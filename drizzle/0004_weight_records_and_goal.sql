CREATE TABLE weight_records (
  id integer PRIMARY KEY AUTOINCREMENT,
  date text NOT NULL UNIQUE,
  weight_kg real NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE weight_goal (
  id integer PRIMARY KEY,
  goal_kg real,
  updated_at integer NOT NULL
);
