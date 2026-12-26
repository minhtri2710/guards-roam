# Guards

Pi Roam runs every command an agent writes. With this plugin a person is asked before a dangerous one runs, or it is
refused, by rules only people can change.

**It is a safety net, not a sandbox.** A rule is a pattern on the text of a command. It stops an agent's mistake; it
does not stop an agent, or a text that steers one, that looks for a way round. See [What it can't stop](#what-it-cant-stop).

## Use

The rules are in Global Settings, under Guards: one text for the whole Pi. An Admin of Pi changes it; the next call is
judged by the new text. A text with a line that is no rule is not saved.

```text
otherwise allow
ask rm -r*
deny git *push* --force*
ask tool pi__control__plugins__switch
```

- `allow`, `ask` or `deny`, then a command. `*` is any text, and `git push *` is also `git push` alone.
- The strictest rule that matches wins: deny, then ask, then allow. The order of the lines doesn't matter.
- `otherwise` is for a command no rule matches; `allow` without the line.
- `tool` and a name is a tool, whatever its arguments: also one of an MCP server. `otherwise` is not for tools.
- Write a command without quotes: `rm '-rf' x` is matched as `rm -rf x`.

It starts with rules that ask before `sudo`, `rm -r`, `dd`, a forced push, `git reset --hard`, `git clean`,
`npm publish`, `curl … | sh` and a few more, and before an agent installs, removes, updates, applies or switches a
plugin. Everything else runs.

When a rule asks, the call waits. Its card stands under the call and in the Inbox of everyone with Participant or more
in the session, with the whole command and the rule. Yes runs this one call; No and Decline refuse it, and so does the
end of the question's time. The wait outlasts a restart of Pi.

## What it judges

Every call of `bash`, and what agents open or type in the Terminals pane: by the main agent, subagents and scripts, in
every session, also through a tool that runs its command with `bash`, such as Heavy lane. It reads the line as bash
does and judges each command in it:

- in a chain, a loop, a function, a subshell, `$(…)`, backticks, `<(…)`;
- in quotes, with a path before it (`/bin/rm`), after `A=1`;
- in the text given to a shell: `sh -c '…'`, `eval`, `sh <<E`;
- behind `sudo`, `env`, `xargs`, `find -exec`, `timeout`, `ssh` and the like.

A line it can't read to its end, or a command whose name is only known when it runs (`$TOOL -rf x`), is asked about.
If it can't read the rules, nothing runs.

## What it can't stop

- **What a program does.** `sh clean.sh`, `npm run clean`, `make`, `python3 -c …`, a git alias or a shell alias: it sees
  that line, not what follows from it. Writing `rm -rf` into a script and running the script passes.
- **The same thing in other words.** `rm $FLAGS x` hides the flags, `env $TOOL` the program, `mv x /tmp` is no `rm`. A
  rule for `git push *` doesn't match `git -C folder push`; `git *push*` does, and a little more.
- **Redirections.** `echo a > /etc/hosts` is `echo a` to a rule.
- **Files changed without a command:** the `write` and `edit` tools, unless a rule names the whole tool.
- **Other tools:** what an MCP server or a plugin does by itself, unless a rule names the tool.
- **A command typed in pieces** into a terminal, or typed into a program that is no bash.
- **Another plugin** that changes a call after the guards judged it. Plugins are trusted code.
- **Someone with a shell on this machine,** which every agent with `bash` here is. Through Pi Roam no agent can change
  the rules, remove or hide them from the guards, or answer a question, whatever its role. But a command that no rule
  stops can edit Pi's own files or this plugin's, and the plugin tools switch a plugin off once a person said yes, or
  freely if you delete those rules. With the plugin off or gone nothing is guarded, and a call that still
  waits for its answer runs once the question is answered, even with No.

An agent you don't trust belongs in a sandbox or on another machine, without your accounts.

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
