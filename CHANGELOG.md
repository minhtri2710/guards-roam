# Changelog

## [Unreleased]

- The settings show the rules as three lists, Block, Ask me and Allow, where you add one in steps and remove one. The text stays
  and is still all that is stored. A change made from rules somebody else changed since is refused. Adding warns of quotes, which never match,
  and takes no tool name with a space.
- The question and the README say what happens to a waiting command when Guards is switched off or removed: it runs.
- The first rules also catch `rm -vrf`, `rm -fR`, `rm -dr`, `rm --recurs`, `git push -uf`, `-d`, `:branch`, `--mirror` and
  `--prune`, `npm -w a publish`, `bash -s -- a`, `bash -`, `dash`, `ksh`, `bash -x <(…)`, `source <(…)`. Rules you have
  saved stay as they are.
- `ask` and `deny` match a call also with its short flags apart, without the options before a subcommand of `git` and
  `npm`, and without a shell's options. For them a `*` between two spaces is also no text.
- Rather ask too often than miss: `push`, `reset` and `clean` are found anywhere behind `git`, and `git` is read as a
  program that runs others (`submodule foreach`, `bisect run`, `rebase -x`, settings, `GIT_…` variables). `git $X …` and an
  alias given with `-c` are asked about. So are more harmless lines; the README lists them.
- New first rules: `git checkout .`, `-- a` and `-f`, `git restore`, `git switch -f`, `git stash drop` and `clear`,
  `git branch -D`, `gh repo delete`, `terraform destroy`, `docker system prune`, `docker volume rm` and `prune`, and `curl` or
  `wget` into `python`, `node`, `perl`, `ruby` or `php`. Saved rules stay as they are; the README has the lines to paste.
- More programs that run others: `npx`, `npm exec`, `uv run`, `docker exec`, `flock`, `mise` and the like. Also `sh -- -`, `ash`,
  `fish`, `csh`, `tcsh` and `bash /dev/fd/0` behind a pipe.
- A quoted word that looks like the shell's own (`'{' x`, `'for' x`) is judged as a program's name too, and the body of
  `for a do …; done` is read.
- A line too long to follow is asked about soon, instead of read for many seconds.
- A rule that turns to deny while a call waits takes its question back.

## [0.1.0]

- First version: rules for the whole Pi, a gate on the agents' tool calls, and a question to a person.
