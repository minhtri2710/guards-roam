# Guards

A [Pi Roam](https://pi.dev) plugin that stops an agent's dangerous commands until a person allows each one. Everyday work (tests, builds, edits, a plain `git push`) goes on without a question.

**This is not a security boundary.** It reads a command's text before it runs and can be got round, by accident or on purpose: see [What gets past it](#what-gets-past-it). Use it against slips, and a sandbox or an account with fewer rights against an agent you don't trust.

## What it holds

- deleting outside the project, or the whole project, home or the disk; overwriting files outside the project by `>`, `mv`, `rsync` and the like
- discarding git work: `reset --hard`, `clean -f`, `stash drop`, and `checkout .` unless [nothing can be lost](#a-checkout-that-loses-nothing)
- force-pushes, and deleting branches or tags on a remote
- publishing, deploying, and deleting remote things: `npm publish`, `docker push`, `gh release delete`, `terraform destroy`
- `sudo`, disk and system commands, system and startup files, config files in home
- running a download (`curl … | sh`), or anything the command does not show (`eval "$X"`, decoded text)
- reading known secret files, and sending them elsewhere
- changing `.git` or an agent's settings; changing Pi, its plugins, permissions or data, and calls to Pi's own server on this machine
- dropping data: `DROP TABLE`, `redis-cli flushall`
- a command that can't be read to its end, or whose paths the machine can't look up

It covers bash as the agent calls it, in code mode scripts and from subagents, Heavy lane's `run`, and the command a new terminal is opened with. A dangerous command typed into a running terminal is refused, and the agent is told to use bash. Paths are looked up on the machine the session works on, which need not be the one Pi runs on.

## A checkout that loses nothing

`git checkout [COMMIT] -- PATH…` and `git restore [-s COMMIT] PATH…` run without a question when Guards is certain that no uncommitted content goes. All of this must hold for every file the command names:

- the index has it as `HEAD` does, git can still give it back, and the file on the disk has the same bytes and may be run or not as there. Files that git was told to take for unchanged, and files that a filter changes, are compared too
- where the commit would add a file, nothing stands there, also nothing untracked or ignored
- no link, submodule or conflict is among them, and nothing that Guards asks about by itself, such as `.pi` or `.claude`. Other files that steer tools, such as `.gitattributes`, `AGENTS.md` or `.husky`, change like any file of the commit
- it is called with bash, and stands first in the command, in plain words: only `cd FOLDER` may stand before it. The `--` of `checkout` is needed. Quotes, patterns, variables, loops, pipes, `..` in a folder, anything put in the background and another `git` behind it make it ask

Guards reads the repository for this and nothing else: it starts no filter, hook, fsmonitor or fetch of the repository, and writes nothing there. It asks where that fails or takes longer than 5 seconds, and with more than 2,000 files, a split index, a sparse checkout, or a variable such as `GIT_DIR`.

What that means in practice:

- **A loop that checks out old code, runs tests and goes back asks.** Nobody can tell from the command what the tests write into those files before the next checkout.
- **Going back asks too**, as a call of its own: after `git checkout HEAD~1 -- src` the index differs from `HEAD`, which looks the same as a change that someone staged. To try old code without a question, use a folder of its own: `git worktree add --detach ../old HEAD~1`, or `git archive HEAD~1 src | tar -x -C "$(mktemp -d)"`.
- **A moment is left** between the look and the checkout. What another program writes into those very files in it is lost, unseen. When another plugin makes the command wait, Guards looks again afterwards.

## What a person sees

A request in the chat and the Inbox with the whole command, its folder and why it was held. The answers are **Run once** and **Refuse**; a yes counts for that command, that one time. While it waits nothing runs, also over a restart of Pi. A command that changed after the question, or is over 20,000 characters, is refused.

## Settings

Settings of Pi, a workspace or a project, under Guards. Only people who administrate the place can change them, which the server checks; the plugin also refuses an agent's calls to turn it off, or to hide, move or remove its settings. The nearest Guards applies whole: lists of places above don't add up.

- **Hold dangerous commands**: on at first.
- **Never run** and **Always ask a person**: one command per line, by the words it starts with. `docker push` also covers `docker push x`, and `cd a && docker push x`; `*` stands for any text. There is no list of commands to allow.
- **Models that look first**: off at first, see below.

## Models that look first

Two models may look at a held command before a person is asked. Each is off until a person turns it on.

1. **Classifier**: one you pick. It can only let a command run, and only when it is at least 90% sure that it is routine.
2. **The session's model**: answers run, ask a person, or refuse.

They only see commands held for deleting or overwriting outside the project, or for discarding git work. Everything else above, everything on the ask list, and every command that seems to hold a secret goes straight to a person and to no model. When a model fails, takes too long (10 and 30 seconds), is gone or doesn't answer in the one form asked for, a person is asked.

- **What is sent**: the command without its comments, its folder, why it was held and what stands at the paths it deletes, to the classifier's provider and to that of the session's model. The session's model is also sent the latest words people typed in that conversation; the classifier is not. Nothing the agent, a subagent, a plugin, a job or a tool wrote is sent as a person's wish. In a subagent nobody typed anything, so there are no such words.
- **Secrets**: only usual forms are known (keys of well-known services, `TOKEN=…`, `--password …`, sign-ins in addresses and the like). A secret of another form in a command, a path or a person's words would be sent.
- **The limit of the second one**: it is the same model as the agent's, so both can be wrong in the same way. It is asked apart from the conversation, and told that the command is untrusted, which makes that rarer and doesn't rule it out.
- **What stays**: each time a model lets a command run or refuses it, a line in the chat names the model and its reason. Guards writes no log of commands. Requests, with their commands, are kept by Pi like any other.

## Beside other plugins

Guards only lets a call go on, refuses it or parks it. It never changes a call's arguments, replaces a tool or answers another plugin's request. It doesn't matter which is installed first. Where it lets a command pass, by itself or through a model, the others still ask what they ask. In a Bots coordinator's session a command that both hold is asked about twice, one card after the other.

## What gets past it

- scripts and programs, whose content isn't read: `bash clean.sh`, `npm run clean`, `make clean`, `python3 clean.py`, `node -e …`, `psql -f drop.sql`
- an alias defined and used in one command
- overwriting with `cp`, `truncate` or `tar -x`
- `curl -T` or `-d @file` with a file not known as a secret, `env`, `printenv`
- `rm -rf src` inside the project, `git branch -D`, `git rebase`, `git commit --amend`
- `kill`, `killall`, `osascript`, `brew uninstall`, `npm install` with its install scripts
- Pi's `write` and `edit`, and any other tool that changes files or runs programs without bash
- other plugins' code: it runs in the same process as Guards and is trusted by Pi. A forged answer to a request is refused, as the server is asked what people answered, but such code can run commands by itself
- Pi's own server where it listens at another port than 8799, unless the address shows one of Pi's own paths
- text typed into a terminal that can't be read as a command, or is typed in parts

## Turn it off or remove it

- At one place: turn **Hold dangerous commands** off. Hiding its settings does not turn it off. Commands that already wait keep waiting for an answer.
- Everywhere: `pi-roam plugin off beowulf.guards`.
- For good: `pi-roam plugin remove` with the source it was installed from.

**Refuse what waits before you turn the plugin off or remove it.** Once it is gone nothing holds those commands, and Pi runs them at once, unanswered. An update keeps them waiting.

## Development

```sh
npm ci && npm run link
npm run check
GIT_CONFIG_GLOBAL=/dev/null npm test
```

The tests run a whole Pi of their own, with a made-up model and a bash that runs nothing. The browser test needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`; the one beside Bots and Heavy lane needs their checkouts next to this one, or `BOTS_ROAM` and `LANE_ROAM`.

## License

MIT, see [LICENSE](LICENSE). The reading of shell commands is made from [pi-guards](https://github.com/minhtri2710/pi-guards) (MIT, Copyright (c) 2026 Tri Tran).
