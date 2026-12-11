# Knowledge

Reusable lessons promoted from experiment NOTES. One line each, linking to the source experiment.
Maintained by the coordinator when a batch of experiments closes.

## Database

- PostgreSQL functions that return rows must be called with `select * from fn(...)`; Npgsql's `CommandType.StoredProcedure` sends `CALL` and only works for procedures. *(setup)*
- `CREATE OR REPLACE FUNCTION` cannot change return or argument types — start every `R__` file with `DROP FUNCTION IF EXISTS`. *(setup)*
- Default privileges are per database: `./lab db new` sets them so tables created later by `lab` are readable/writable by `lab_writer` and readable by `lab_reader`. *(setup)*

## Frontend

## Backend

## Tooling
