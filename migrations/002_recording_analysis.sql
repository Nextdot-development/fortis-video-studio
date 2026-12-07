-- Audio analysis of the raw recording: pauses, noise floor, loudness, peak (used for cuts and the safe gain).
alter table recordings add column analysis jsonb;
