---
name: visualise
description: Make the one picture that lets someone see how a part of a codebase behaves, so that they do not have to run it in their head. Reads the code, works out what the person is trying to understand, records a real run if reading cannot settle it, and chooses the best form, from a few lines or a table to a still picture or an interactive page. Use when the user wants to see, picture, visualise or understand how something in their code works, changes or responds, or asks "what happens when/if ...", "why does it ..." or "could it ...", in any language or kind of project. For a plain flowchart, sequence diagram or table of something already understood, use crayond instead.
argument-hint: "<what do you want to see?>"
---

# Visualise

Ask: **what is the user doing in their head that a picture could do for them?** They may be holding a value from three calls ago, lining up two requests that overlap, or guessing what a different number would do. Draw that relationship.

People understand what they can see. Reading code asks them to play the computer: to run it in their head and remember everything it hides. Do that work for them.

**Show one thing, with radical clarity.** The user chooses which part of the code to look at, and which dimension of it matters: time, order, a value, a quantity, who holds what, what a caller sees. Draw that and nothing else. Do not add a map of the system around it unless they ask for one.

If you can answer in a sentence, answer in a sentence.

## 1. Find the question

Use the user's own words. If they did not say what to look at, use what you were last discussing. If there is nothing, ask in one line.

Start from what surprised them: the place where what they expected and what happens first differ. Then read the code until you can say:

- **What would settle it?** What you would see if the answer were yes, and if it were no.
- **What are the characters?** The few things in *this* code that the question is about, by the names the code uses: a row, a lock, a cached value, a retry count, a balance.
- **What is hidden?** The state that explains the behaviour but that nobody sees: the value under the one on screen, the copy each side holds, how long something was held.

## 2. Get the evidence

A picture is persuasive even when it is wrong. So know where each part of it comes from, and say so on it:

| Evidence | Meaning | Good enough for |
|---|---|---|
| **Read** | You worked it out from the code | Which states exist, what can call what, the order of steps in one function |
| **Recorded** | The real code ran, and this is what it did | Timing, overlap, real data, what a library or database does, how often, anything that surprised someone |
| **Real code, controlled conditions** | The real code ran, but you supplied the clock, the random numbers or the input | Waits too long to sit through, rare cases, a whole range of settings. Check a few against the real thing |
| **Simulated** | A model of the code that you wrote | Only "what if" that the real code cannot be made to show |

**Record when reading could be wrong.** If two parts of the program can interleave, if the answer depends on code you have not read, or if the user says "but it does X", then run it. Otherwise reading is enough, and much quicker. [recording.md](recording.md) shows how to run the real code and read values from inside it, without changing it or stopping it.

Never draw from memory. Never present something you read or simulated as if it had been observed. If nothing can see the part that matters, say that.

## 3. Choose the form

**Start with the smallest thing that shows the contrast**, and stop there if it is enough:

1. **A few lines in the chat**, or a short table. Often this is the answer.
2. **A still picture.** When position, length or overlap carries the meaning.
3. **A picture they can operate.** Only when the question is itself about trying things, or when there is too much to show at once. A control must answer something that a better still picture could not.

**There are three ways of seeing, each more powerful than the one before.** Decide which the question needs:

- **Inside.** Show the values themselves, where they are. Put the hidden state beside what the user sees.
- **Across time.** Turn time into space. Draw the whole path at once, so that a pattern shows, and not one moment after another.
- **Across possibilities.** Do not show one setting, then another. Show the whole range side by side, and measure each. The user then sees which case differs, and also *why*.

Then ask what they are holding in their head:

| They are | So |
|---|---|
| Remembering what was true earlier | Keep it in view. Give each thing one place that never changes, and leave a trail |
| Asking "what if?" | Put that one thing within reach. Keep the ordinary case beside the changed one |
| Puzzled that the same thing went two ways | Find two moments that look the same to them but end differently. Put them side by side, and mark the one fact that differs |
| Wondering why a value is wrong | One row for each place that holds a copy, one column for each moment |
| Asking who feels it | Follow one thing from the caller, through the code, and back |
| Judging a fix | Before and after, on the same scale. Show where they first differ, and whether that reaches anybody |
| Lost in many results | Show all of them, small. Let one lead down to the exact case behind it |

This is a way to think, not a list of layouts. The code and the question decide what the picture looks like. Often it is what the user would sketch on a whiteboard. If you are stuck, [seeing.md](seeing.md) has the ideas behind this, and which one helps with which difficulty.

## 4. Make it

Make **one HTML file that needs nothing else**: no server, no library, no network. Put it in a new folder outside the user's project, unless they want to keep it there. This skill must hold nothing about any particular project.

Copy [page.html](page.html) to begin. It has colours for light and dark (`--accent`, `--other`, `--bad`, `--soft`, `--area`, `--line`), a place for the picture, the answer and the evidence, and an element that recorded data goes into. Change or replace any of it.

- **Work from the data.** Draw from the recording in the page, by code, so that a new run redraws it. Never copy recorded values in by hand. Work the answer out from the data too, so that it changes if the behaviour does.
- **Use position and length for what matters most.** The eye compares those best. Put things to be compared on one shared scale, close together.
- **Show the value itself, on its mark.** Label things where they are, not in a legend. Keep `--bad` for what is wrong.
- **Fill in the evidence line**: which of the four kinds it is, how many runs, and what file and line it is about. If one picture mixes them, make the difference visible, for example with a dashed outline for what was not observed.
- **Let marks lead to their source.** When there is something behind a mark, show it on pointing, on focus and on a tap: the moment, its values, and the line of code.
- Escape text that comes from the program. It can contain anything.

**If they can operate it:**

- The first view must already show the answer, before anything is touched.
- Prefer real results to a model. Record the real code over a whole range, and let the control choose between those runs. If the code is JavaScript that can run by itself, put its real source in the page and call it, with `<` in the source escaped. If it waits, give it a clock that you move forward. Write a model of your own only if neither is possible.
- Keep the original in view beside the changed case, and make it easy to go back. If their sizes are far apart, keep one scale and label the values, or say clearly that the scale changed.
- If time can be moved through, leave the whole trail visible.
- Everything must work from the keyboard. Say next to the control whether it runs real code, chooses a recording, or changes a simulation.

## 5. Check it, then show it

Open the file in a browser that you can take screenshots with, and **look at it**. Fix what fails:

- **At a glance.** Cover the title and the answer. Is the difference still plain, without pointing, moving or remembering anything?
- **Take things away.** What could go without losing the answer? Remove it, then ask again.
- **Up close.** Is any text cut off, overlapping or too small? Does it work in dark mode and in a narrow window, where a wide drawing shrinks its text? Try every control, then undo it. If you worked out a value, follow one back to its source.
- **Is it true?** Try to prove it wrong in one other way: a direct check, the program's own log, its data. Something that was not recorded is not proof that it did not happen.
- **Is it fair?** One run shows that something can happen, not how often.

Then show it. Open it beside the conversation with the `terminal-browser` skill if you can, and give the full path. In a sentence or two, say what it shows, what it is based on, and what it leaves open.

Ask what they expected, or what they want to change. Let what surprises them choose the next picture. When a case changes, check that what you said earlier still holds. Stop when they understand the consequence.

---

The method is adapted from the [oracles-visualize](https://github.com/TanStack/oracles/blob/main/packages/oracles/skills/oracles-visualize/SKILL.md) skill in TanStack Oracles (MIT, © 2026 Tanner Linsley), and from the work of Bret Victor.
