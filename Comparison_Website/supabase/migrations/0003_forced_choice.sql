-- Forced choice: a vote must be A or B (no 'tie' / 'both_bad').
-- NOT VALID = enforced for every new vote; old test votes aren't re-checked.
alter table votes drop constraint if exists votes_winner_check;
alter table votes add constraint votes_winner_check check (winner in ('a', 'b')) not valid;
