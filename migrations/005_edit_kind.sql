-- What the edit makes, chosen first on New edit (long, short, myth-fact, bg-cut, testimonial). Null for older edits.
alter table edits add column kind text;
