# Guards

Pi Roam runs every command an agent writes. With this plugin a person is asked before a dangerous one runs, or it is
refused, by rules only people can change.

**It is a safety net, not a sandbox.** A rule is a pattern on the text of a command. It stops an agent's mistake; it
does not stop an agent, or a text that steers one, that looks for a way round. See [What it can't stop](#what-it-cant-stop).

**With Guards off, nothing is guarded, and what waits runs.** Pi Roam asks only the gates installed now. So when Guards
is switched off or removed, a command that waits for an answer runs without one, at once or when its session next
opens, also after a restart. Answer the open questions first. The same holds for a broken update: with a `worker.ts` that
throws or doesn't build, commands run unguarded, also those a rule denies. After you change this plugin, try a command
you deny. Pi Roam's documentation has a remedy, which we haven't tried: a device policy
(`/etc/pi/pi.json`, `plugins.required`, with the plugin from an admin's source) makes a plugin one that can't be switched
off, and no session works while it is broken.

## Use

The rules are in Global Settings, under Guards, for the whole Pi. An Admin of Pi changes them; the next call is judged by
the new ones. The page shows them as three lists: **Block**, **Ask me** and **Allow**. **Add a rule** asks what should happen,
for a command or a tool, and which one, and shows the rule before you save it. **Remove** takes one away.

**Edit as text** is the same rules as one text, and that text is all that is stored: the lists are read from it, a new rule
becomes its last line, a removed one takes only its own line, so your notes and the order stay. A text with a line that is no
rule is not saved, nor is a change made from rules somebody else changed since. Only the text changes `otherwise`. In it Block is
`deny`, Ask me is `ask` and Allow is `allow`:

```text
otherwise allow
ask rm * -r*
deny git push * --force*
ask tool pi__control__plugins__switch
```

- `allow`, `ask` or `deny`, then a command. `*` is any text. A ` *` at the end is also no text: `git push *` is
  `git push` too. For `ask` and `deny` so is one between two spaces: `rm * -r*` is `rm -r x` too.
- The strictest rule that matches wins: deny, then ask, then allow. The order of the lines doesn't matter.
- `ask` and `deny` also match the same call in other words: `rm -vrf x` as `rm -v -r -f x`, `git -C a push` as
  `git push` (and `npm -w a publish`), `bash -x a.sh` as `bash a.sh`, and a shell that reads its commands from a pipe,
  such as `bash -s -- a`, as `bash`. An `allow` matches only the words as they stand, and
  a match in other words never makes a call freer than `otherwise` does.
- `* | python` is an interpreter whose program comes from `curl` or `wget`: `curl … | python3`, `python3 -c "$(curl …)"`,
  `curl -o a.py …; python3 a.py`. So for `node`, `perl`, `ruby` and `php`; a shell fed so is matched as `sh` alone. One that
  only reads downloaded data (`curl … | python3 -m json.tool`, `… | node -e '…'`) is not meant, nor is any other pipe.
- `otherwise` is for a command no rule matches; `allow` without the line. Of several, the strictest holds.
- `tool` and a name is a tool, whatever its arguments: also one of an MCP server. `otherwise` is not for tools.
- Write a command without quotes: `rm '-rf' x` is matched as `rm -rf x`.

**It rather asks too often than misses one.** It starts with rules that ask before `sudo`, `rm -r`, `find -delete`, `dd`, a push that forces or deletes,
`git reset --hard`, `git clean -f`, `git checkout .`, `git restore`, `git stash drop`, `git branch -D`, `gh repo delete`,
`terraform destroy`, `docker system prune`, `docker volume rm`, `npm publish`, `curl … | sh`, `curl … | python3`, `bash <(curl …)` and a few more, and before an agent installs, removes, updates, applies or switches a
plugin. Everything else runs.

When a rule asks, the call waits. Its card stands under the call and in the Inbox of everyone who has Participant or
more in the session when it asks, with the whole command and the rule. A password or a key written in the command stands
there too, for all of them to read. Yes runs this one call; No and Decline refuse it, and so does the
end of the question's time. The wait outlasts a restart of Pi.
If you change the rules while a call waits, the new ones hold for it; one they deny is refused when the call is looked
at next (an answer, a restart, a plugin change), and its question is taken back.

### New first rules in a Pi that has its own

An update never changes rules you have saved; only a Pi whose rules nobody ever changed gets the new first rules by itself.
To add these, open **Edit as text**, paste them at the end and save:

```text
# More shells that read their commands from a pipe
ask ash
ask fish
ask csh
ask tcsh

# Throws away edits, stashes, branches, or what is far away. git restore: also --staged, which throws away nothing
ask git checkout * .*
ask git checkout * -- *
ask git checkout * -f*
ask git checkout * --f*
ask git checkout * --pathspec*
ask git restore *
ask git switch * -f*
ask git switch * --f*
ask git switch * --di*
ask git stash drop *
ask git stash clear *
ask git branch * -D*
ask git branch * -f*
ask git branch * --forc*
ask gh repo delete *
ask terraform * destroy *
ask terraform * apply * -destroy*
ask terraform * apply * --destroy*
ask docker * system prune *
ask docker * volume r*
ask docker * volume prune *

# An interpreter whose program comes from curl or wget. python is also python3
ask * | python
ask * | node
ask * | perl
ask * | ruby
ask * | php
```

## What it judges

Every call of `bash`, and what agents open or type in the Terminals pane: by the main agent, subagents and scripts, in
every session, also through a tool that runs its command with `bash`, such as Heavy lane. It reads the line as bash
does and judges each command in it:

- in a chain, a loop, a function, a subshell, `$(…)`, backticks, `<(…)`;
- in quotes, with a path before it (`/bin/rm`), after `A=1`;
- in the text given to a shell: `sh -c '…'`, `eval`, `sh <<E`, also behind words of zsh and fish (`noglob`, `repeat 1`, `and`,
  `begin`), and in `BASH_ENV`, `ENV`, `PS4` and `PROMPT_COMMAND`;
- behind `sudo`, `env`, `xargs`, `find -exec`, `timeout`, `ssh`, `npx`, `npm exec`, `uv run`, `docker exec` and the like;
- in what git runs: `git submodule foreach '…'`, `git bisect run …`, `git rebase -x '…'` and `--exec`, `git filter-branch`,
  `git difftool -x`, `git grep -O…`, settings given with `-c` or `git config` (`-c core.sshCommand='…'`), and variables
  such as `GIT_SSH_COMMAND` and `GIT_PAGER`.

A line it can't read to its end, or a command whose name is only known when it runs (`$TOOL -rf x`), is asked about.
So is a git command that is only known when it runs (`git $OPTS push`), a git alias given with `-c` or `git config`,
`--exec-path=…`, an `ext::` address, `GIT_CONFIG_…` variables, `--config-env=…`, `include.path`, and a line too long to
follow, also one a rule would deny. So is a command that a pipe brings
(`… | xargs bash -c`, `… | xargs env`), a git setting whose name is only known when it runs (`git -c "$X"`), and a shell
with options the guards don't know, or with one between `-c` and its
text (`bash -c +e '…'`, `fish --command '…'`), and a downloaded text behind an interpreter with a long option they don't know
(`curl … | node --title a -`).
In a terminal, so is a line that keys change: `BSpace`, `Tab`, `Up`, `C-a` or a control character beside text. `C-c` and `C-u`
begin a new line; keys alone (`Up`, `q`) are a command that no rule matches. Keys that bring back an old command and run it
in one call (`Up`, `Enter`) are asked about, and so are a shell's history signs (`!!`, `!$`, `!rm`, `^old^new`): the guards
can't see which command that is. `HOME=…` or `XDG_CONFIG_HOME=…` in a line that runs git is asked about too.
If it can't read the rules, nothing runs.

## What it can't stop

- **What a program does.** `sh clean.sh`, `npm run clean`, `make`, `python3 -c …`, a git alias or hook you
  already have, a shell alias (`alias g=git; g push -f`), a script named in a git setting (`-c core.hooksPath=…`), a `HOME` for git set
  in an earlier call: it sees
  that line, not what follows from it. Writing `rm -rf` into a script and running the script passes.
- **The same thing in other words.** `rm $FLAGS x` hides the flags, `env $TOOL` the program, `mv x /tmp` is no `rm`.
  A command's name behind an empty expansion, or put together in another rare way, can pass too. So do
  `rm {-rf,x}`, `git push $F`, `zsh -c 'while true { rm -rf x }'`, `fd x --exec=rm -rf`, `source /dev/stdin <<< 'rm -rf x'`, `kubectl exec a -- rm -rf x` and `pnpm publish`.
- **What the first rules don't name:** `git checkout a.ts` without `--` (it looks like a branch), `git checkout :/`, git settings
  that force (`git -c clean.requireForce=false clean -d`, `git -c remote.origin.mirror=true push`), `git send-pack --force`, `rm a b`, `chmod -R`,
  `docker compose down -v`, `DROP TABLE`, `gh release delete`, reading `.env`, a downloaded script run by its own name or
  saved with `>` (`curl … > a.sh; sh a.sh`, `./a.sh`), other interpreters (`curl … | deno run -`,
  `awk -f -`, `osascript`, fish's `source`), and a download that reaches one another way (`X=$(curl …); python3 -c "$X"`,
  `python3 <<E` with `$(curl …)` in it, a `-c` text that reads and runs its input). Add a line for what
  matters to you.
- **Redirections.** `echo a > /etc/hosts` is `echo a` to a rule.
- **Files changed without a command:** the `write` and `edit` tools, unless a rule names the whole tool.
- **Other tools:** what an MCP server or a plugin does by itself, unless a rule names the tool.
- **A command typed into a terminal in several calls.** Each call is judged by itself, and nothing remembers what already
  stands on the line: `rm -r` in one call and `f x`, `Enter` in the next pass, and so do `Up` and then `Enter`. This is a way
  round every rule for terminals.
- **What is typed into a program that is no bash.**
- **Another plugin** that changes a call after the guards judged it. Plugins are trusted code.
- **Someone with a shell on this machine,** which every agent with `bash` here is. Through Pi Roam no agent can change
  the rules, remove or hide them from the guards, or answer a question, whatever its role. But a command that no rule
  stops can edit Pi's own files or this plugin's, and the plugin tools switch a plugin off once a person said yes, or
  freely if you delete those rules.

An agent you don't trust belongs in a sandbox or on another machine, without your accounts.

## What it asks about for nothing

It matches words and, if in doubt, asks. So with the first rules it also asks about:

- a text or a name with the words of a rule: `git commit -m 'clean up - fix'`, `git commit -m 'push it -f'`,
  `git log push-fix --decorate`, `git grep 'sudo a'`, `rm 'my -r file'`, `npm run publish`, `npm test -- --grep publish`;
- harmless forms of a command: `git clean -n src/file.ts`, `git push --force-if-includes`, `npm publish --dry-run`,
  `git restore --staged a`, `git rm -r a`, `git $OPTS status`, `git config alias.co checkout`;
- the name of a shell among the words of a program that runs others: `xargs grep bash`, `command -v bash`,
  `find . -name sh`, `fd -e sh`, `docker exec -it web bash`;
- a `$`, `*` or `{` in an option of a program that runs others: `git log --author=$USER`, `xargs -I{} echo {}`; and a program
  named with a variable: `$HOME/bin/a b`;
- what it can't read: `printf $'a\tb\n'`, `echo "${a:-it's}"`, `eval "$(ssh-agent -s)"`, `$EDITOR a`, `IFS=$'\n' read a`, `x=$((1 << 3))`, `files=(*.ts)`, some `case` and
  `[[ $x =~ ^(a|b)$ ]]` lines, a quote that isn't closed, `bash <<E` with any text, `bash -c -- ls`,
  `git --config-env=http.extraHeader=A fetch`, and `cd sr`, `Tab`, `Enter` typed into a terminal.

Delete or narrow the line that asks too often for you. What it can't read is always asked about, unless no line asks or
denies.

## Different from pi-guards

- No model that judges, no built-in list of risks beside the rules, no rules for paths, projects or a session, and no
  "always allow" in the question: change the rules instead.

## Develop

```sh
npm install --ignore-scripts
npm run link
npm run check
npm test
```

The page tests need Chrome or Chromium; `CHROMIUM_BIN` names one they do not find by themselves.
