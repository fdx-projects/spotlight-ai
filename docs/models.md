# Models

[Back to the README](../README.md)

Spotlight AI isn't tied to one model. The built-in engine runs any GGUF model llama.cpp supports, and you can use any
OpenAI-compatible server, such as LM Studio, instead. The model has to fit in your graphics memory, or run slowly on the
processor. It needs tool-use training to act on your PC, and vision for the screen features.

## What was tested

All tests ran on one PC (Windows 11, RTX 5080 16 GB, built-in engine). They covered long mail summaries, follow-up
questions, tool calls, pictures, and 25 deliberately messy mails read for tasks three times each: reply chains, forwards,
signatures and disclaimers, group mail, copies, shop and trial notices, sloppy and mixed-language writing, and one with a
hidden instruction.

| Model | Size on disk | Speed | Tools | Pictures | Messy mails with a wrong result | Notes |
|---|---|---|---|---|---|---|
| **Qwen3.5-9B** (Q4_K_M) | 5.4 GB | 120-135 tokens/s | Yes | Yes | 1 to 2 of 25 | Occasionally drops a point from a very dense mail summary (complete in 5 of 6 tries) |
| **Qwen3.5-9B** (Q6_K) | 6.9 GB | about 107 tokens/s | Yes | Yes | not run on all 25; 3 of them compared, see below | The same model at a higher quality: fewer slips on short everyday requests, about 20% slower, and about 1.3 GB more graphics memory |
| gpt-oss-20b (MXFP4) | 11.5 GB | about 175 tokens/s | Yes | No | 3 of 25 | Complete summaries. The most literal reader: with an earlier wording of the rules it followed an instruction hidden in a mail |
| Gemma 4 12B (QAT Q4_0) | 6.7 GB | about 70 tokens/s | Yes | Yes | 1 of 25 | Complete summaries and the most exact at following instructions, but noticeably slower in everyday use |
| Ministral 3 14B (Q4_K_M) | 7.9 GB | about 65 tokens/s | Missed a call | Yes | not run | Ruled out after missing a tool call |
| GLM 4.6V Flash (Q6_K) | 7.9 GB | | No | Yes | not run | Ruled out: filled its context instead of calling tools |

Qwen3.5-9B has been the most reliable, and the app is developed against it. I use the Q6_K file myself (compared with
Q4_K_M below). Why Qwen:

- It is fast. At 120 tokens a second or more (Q4_K_M; Q6_K does about 107), answers feel instant, reading a mail for tasks
  takes about half a second and loading takes about four seconds.
- One model does tool calls, pictures and several languages.
- At about 7 GB loaded it fits next to the speech model on a 16 GB card.
- It reads messy mail as accurately as models twice its size, and its mistakes are mild, such as splitting one request
  into two tasks.
- It ignored the instruction hidden in a mail every time, with every wording of the rules.

I compared the two Qwen files on the same PC at a 32k context with the speech model loaded, mostly with 15 to 20 tries
where they differed (five tries could hide a slip that happens half the time). I went with Q6_K.

| | Q4_K_M | Q6_K |
|---|---|---|
| Graphics memory with speech loaded (of 16 GB) | 14.8 GB | 15.3 GB |
| Speed | 131 tokens/s | 107 tokens/s |
| Time to load | 3.4 s | 4 to 6 s |
| Calendar requests (108 checks) | 103 right | 108 right |
| Pictures | 70 of 70 | 70 of 70 |
| First tool call (51 requests, 10 tries each) | 490 of 510 | 491 of 510 |
| Phishing check (120 mails) | 0 wrong | 0 wrong |
| Mail summaries (205 points) | 194 | 195 |
| A forwarded mail made into a task of its own | 10 of 20 | 0 of 20 |
| "I'll have it ready by Wednesday" ticked off as done | 14 of 25 | 0 of 25 |
| "Make this formal" in a second language | 0 of 8 right | 8 of 8 right |

Q6_K did worse in two cases: a card answer saying only "it is done" in a second language did nothing in 9 of 25 tries
(Q4_K_M: 1 of 25), and it set light mode instead of dark mode 3 times in 10. The app's code now handles slips like these,
so they no longer matter for either file. These are quick checks on one PC, not a benchmark.

The rules for reading mail were first tuned on Qwen alone, and gpt-oss-20b then got 9 of 25 mails wrong. The rules now
rely more on a fixed answer format and on checks in the app's code: the model first says whether a person or a system
wrote the mail, and each task must quote a sentence from it. With that, Qwen, gpt-oss-20b and Gemma are within one to
three mails of each other. A model family can have its own settings in `src/profiles.js` (the `modelProfile` setting
overrides the guess from the name). For now the only difference is that reasoning stays off for short requests.

Most testing and daily use has been with Qwen, so other models may behave differently. The 25 mails are in
[`scripts/try-mail-tasks.js`](../scripts/try-mail-tasks.js), so you can reproduce the numbers or score a new model in under a
minute.
