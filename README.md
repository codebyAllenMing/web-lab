# web-lab

A playground for web technology experiments — frameworks, frontend–backend integration, databases.

These are **experiments, not products**: each one is a snapshot of trying something out. Some are finished, some are abandoned, and every one ends with a short conclusion of what was learned.

- **[INDEX.md](INDEX.md)** — every experiment with date, tags, status and a one-line summary
- **[KNOWLEDGE.md](KNOWLEDGE.md)** — reusable lessons collected across experiments

## Layout

```
experiments/
  0001-some-topic/
    README.md      goal, how to run, conclusion
    NOTES.md       the details: pitfalls, decisions, references
    frontend/      web frontend (if any)
    backend/       backend (if any)
    app/           client app such as Flutter (if any)
    db/            Flyway migrations, seed, generated schema snapshot
```

Each experiment is self-contained — no shared packages, no imports between experiments.

## Running an experiment

Requirements (macOS + Homebrew):

```sh
brew install postgresql@18 pgvector mkcert flyway
mkcert -install        # once per machine
./lab setup            # PostgreSQL on port 5440, roles, local HTTPS certificate
```

Then, for experiment `0012`:

```sh
./lab db start
./lab db reset 0012    # build its database from migrations + seed
```

and follow the experiment's README. Ports are derived from the number: backend `20000 + n`, frontend `30000 + n` (experiment 0012 → 20012 / 30012). Everything runs on HTTPS with a locally trusted certificate.

`./lab` with no arguments lists all commands.

## License

[MIT](LICENSE)
