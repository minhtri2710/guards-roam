# Changelog

## [Unreleased]

- The question and the README say what happens to a waiting command when Guards is switched off or removed: it runs.
- The first rules also catch `rm -vrf`, `rm -fR`, `rm -dr`, `rm --recurs`, `git push -uf`, `-d`, `:branch`, `--mirror` and
  `--prune`, `npm -w a publish`, `bash -s -- a`, `bash -`, `dash`, `ksh`, `bash -x <(…)`, `source <(…)`. Rules you have
  saved stay as they are.
- `ask` and `deny` match a call also with its short flags apart, without the options before a subcommand of `git` and
  `npm`, and without a shell's options. A `*` between two spaces is also no text.
- No more questions about `IFS=$'\n' read a`, `fd -e sh`, `find . -name sh`, `command -v bash`, or a commit message such
  as `clean up - fix`.
- A rule that turns to deny while a call waits takes its question back.

## [0.1.0]

- First version: rules for the whole Pi, a gate on the agents' tool calls, and a question to a person.
