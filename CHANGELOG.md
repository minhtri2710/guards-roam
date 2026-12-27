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
- A shell with options the guards don't know is asked about, and all it is given is read: `bash -c +e '…'`,
  `bash -c -o errexit '…'`, `fish --command '…'`. Also read: `eval -- '…'`, `coproc a if …`, and `\"` in backticks between
  double quotes. These ran without a question.
- Also asked about: `git push -4f`, `git --config-env=…`, `include.path`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM` and
  `GIT_CONFIG`, and a download behind an interpreter with a long option the guards don't know (`curl … | node --title a -`).
- In a terminal, a line that keys change (`BSpace`, `Tab`, `Up`, control characters) is asked about. `C-c` and `C-u` begin a new
  line, so what follows them is judged by itself.
- Keys that bring back an old command and run it in one call (`Up`, `Enter`), a shell's history signs in a terminal (`!!`,
  `!$`, `!rm`), and `HOME=…` or `XDG_CONFIG_HOME=…` before git are asked about.
- These ran without a question: what stands behind `${a:- # }` or a here-document line that ends in `\`, words of zsh and fish
  (`and`, `begin`, `noglob`, `repeat`), `$(…)` in `BASH_ENV`, `ENV` and `PS4`, a command that a pipe brings
  (`… | xargs bash -c`), `git clone --config=…`, `git -c "$X"`, and git's short forms (`git push --mir`, `git reset --h`).
- Brackets nested too deep to read are a question; they were an error.
- Of several `otherwise` lines the strictest holds, no longer the last.
- A rule that turns to deny while a call waits takes its question back.

## [0.1.0]

- First version: rules for the whole Pi, a gate on the agents' tool calls, and a question to a person.
