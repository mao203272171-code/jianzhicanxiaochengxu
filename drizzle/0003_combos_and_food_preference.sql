ALTER TABLE foods ADD COLUMN preference text NOT NULL DEFAULT 'normal';
--> statement-breakpoint
CREATE TABLE combos (
  id integer PRIMARY KEY AUTOINCREMENT,
  name text NOT NULL,
  source text NOT NULL,
  meal_type text NOT NULL,
  items text NOT NULL,
  is_preset integer NOT NULL DEFAULT 0,
  created_at integer NOT NULL
);
