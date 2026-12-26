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

The rules are in Global Settings, under Guards: one text for the whole Pi. An Admin of Pi changes it; the next call is
judged by the new text. A text with a line that is no rule is not saved.

```text
otherwise allow
ask rm * -r*
deny git push * --force*
ask tool pi__control__plugins__switch
```

- `allow`, `ask` or `deny`, then a command. `*` is any text. With a space before it and a space or the end behind it, it is also
  no text: `git push *` is `git push` too, `rm * -r*` is `rm -r x` too.
- The strictest rule that matches wins: deny, then ask, then allow. The order of the lines doesn't matter.
- `ask` and `deny` also match the same call in other words: `rm -vrf x` as `rm -v -r -f x`, `git -C a push` as
  `git push` (and `npm -w a publish`), `bash -x a.sh` as `bash a.sh`, and a shell that reads its commands from a pipe,
  such as `bash -s -- a`, as `bash`. An `allow` matches only the words as they stand.
- `otherwise` is for a command no rule matches; `allow` without the line.
- `tool` and a name is a tool, whatever its arguments: also one of an MCP server. `otherwise` is not for tools.
- Write a command without quotes: `rm '-rf' x` is matched as `rm -rf x`.

It starts with rules that ask before `sudo`, `rm -r`, `find -delete`, `dd`, a push that forces or deletes,
`git reset --hard`, `git clean -f`, `npm publish`, `curl … | sh`, `bash <(curl …)` and a few more, and before an agent installs, removes, updates, applies or switches a
plugin. Everything else runs.

When a rule asks, the call waits. Its card stands under the call and in the Inbox of everyone who has Participant or
more in the session when it asks, with the whole command and the rule. A password or a key written in the command stands
there too, for all of them to read. Yes runs this one call; No and Decline refuse it, and so does the
end of the question's time. The wait outlasts a restart of Pi.
If you change the rules while a call waits, the new ones hold for it; one they deny is refused when the call is looked
at next (an answer, a restart, a plugin change), and its question is taken back.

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
- **The same thing in other words.** `rm $FLAGS x` hides the flags, `env $TOOL` the program, `mv x /tmp` is no `rm`.
  A command's name behind an empty expansion, or put together in another rare way, can pass too.
- **Redirections.** `echo a > /etc/hosts` is `echo a` to a rule.
- **Files changed without a command:** the `write` and `edit` tools, unless a rule names the whole tool.
- **Other tools:** what an MCP server or a plugin does by itself, unless a rule names the tool.
- **A command typed in pieces** into a terminal, or typed into a program that is no bash.
- **Another plugin** that changes a call after the guards judged it. Plugins are trusted code.
- **Someone with a shell on this machine,** which every agent with `bash` here is. Through Pi Roam no agent can change
  the rules, remove or hide them from the guards, or answer a question, whatever its role. But a command that no rule
  stops can edit Pi's own files or this plugin's, and the plugin tools switch a plugin off once a person said yes, or
  freely if you delete those rules.

An agent you don't trust belongs in a sandbox or on another machine, without your accounts.

## What it asks about for nothing

It matches words, so with the first rules it also asks about:

- the name of a shell among the words of `sudo`, `env`, `xargs`, `ssh` and the like: `xargs grep bash`;
- `eval "$(ssh-agent -s)"`, `bash <<E` with any text, and `$'\x41'`;
- a file name with an option in it: `rm 'my -r file'`.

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
