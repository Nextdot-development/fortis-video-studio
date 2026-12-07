-- Words spoken in the raw recording with their times (whisper.cpp, run on this machine); null until transcribed.
alter table recordings add column transcript jsonb;
