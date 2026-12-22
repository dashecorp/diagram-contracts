---
title: Briefing the worker
kind: working-paper
status: historical
owner: lead
---

# Briefing the worker

Written by hand by the lead on 2026-12-22, after the [Java experiment](worker-records.md#the-java-experiments-result). These are the rules that experiment taught a lead who gives a low-cost model one bounded job at a time. Each rule names the jobs that taught it; rule 9 names the result. A job's row in the [first-pass table](worker-records.md#first-pass-quality) holds the full account, and the [job ledger](worker-records.md#job-ledger) its requests and cost. No check holds this page.

[How a patch gets accepted](worker.md#how-a-patch-gets-accepted) says who reads a patch and who decides. This page is about the brief.

## The rules

### 1. Write the tests first, and run or trace each one before the job

A wrong test of the lead's costs twice: the worker may bend the code to it, or search for a fault that is not there. In P10-2a the cause was "A lead-written test that nobody had run (the lead's machine has no JDK): it was wrong, and the worker bent the code to it". In P10-4b a wrong test of the lead's cost more than the code: "USD 0.55 of this job's 0.75 went into nine steps of searching for a fault that was not the worker's". Since P10-2a, "a test that looks wrong is the worker's reason to stop".

### 2. Put a rule in a page and pin it with a test before a brief restates it

What a page does not say, the worker cannot know, and a brief that fills the gap is one more place to get the rule wrong. In P10-1b both misses were the brief's: "a rule the docs did not state (what happens to the later handlers at a dead letter) and one the lead restated wrongly (which clock reading counts)". In P10-4a one difference from the other apps came from "a rule the docs did not state (which of two equal field names counts): reading the other apps is what found it". The worker cannot do that reading, and the tests pin only what the lead thought of. In P10-3b the brief asked for a local error where the docs name the shared kernel's: "read every page a rule cites before writing the brief's version of it".

So the order is: the docs state the rule, a test pins it in every app, the brief names the rule as the docs name it, and the fresh review compares the worker's code with the other apps step by step.

### 3. Keep a job small

P10-2a, the SQL layer, was one job of 1,247 first-pass lines. It had eight of the Java app's 14 findings above P3 and then took six fix rows. Its first fix job was given too much: "the session ended on a failed context compaction after one edit", and "The rest of that brief went to smaller jobs, each with two to five files to read". Each of the five fix jobs after it took one round of at most seven steps.

Lending and main were then built in stages (D126, D127 in the [decisions log](../decisions-log.md)). A stage was one component or one concern, not a much smaller patch: the first patches of two lending stages had 891 lines and 1,025 lines (the second in two accepted patches), against P10-2a's 1,247. The last four jobs had no finding above P3. Those jobs also had briefs that named what to read, and one run cannot say how much each of the two did.

### 4. Name the files to read, as one first step, and forbid searching

"The worker reads what a brief lets it read." In P10-3c, "Read the package" became 98 reads and no file; "read these 17 files, nothing else" still became 89 reads and half the job; "read these in your first step as one batch, write from the second" became 28 tool calls and the finished patron in 7 steps. The brief of P10-4c named "18 files to read by name, three of them by line range", quoted every rule and listed the places to change. Its row gives "8 requests and USD 0.14 for the largest spread of edits so far (four modules)" for the first round; the ledger has 12 requests and USD 0.233 for the job's two rounds.

A page that says where code goes stays in the list, or its sentence goes into the brief. The shortened list of P10-3c had dropped the layers page, "and the policies landed in the use case".

### 5. Count a job's cost as its requests times its context

"The gateway accounts every token of context at each request, cached or not, so a job's cost is its requests times its context" (P10-4b). A session that searches pays for its whole history again at every step. That is why rule 4 saves money as well as findings.

### 6. A sentence about shape is followed to the letter, so say where it holds

In P10-2b both findings caused by the brief came from one sentence each: "types are final classes" was true of the face only, and "cite the rule number above" put the brief's numbers into the repository. In P10-3a, "A fix brief is followed to the letter, so it has to name everything that must go".

### 7. Say what an open choice is for, or name the model to follow

"A brief that says what to build and leaves the shape open gets a shape to check" (P10-3a): the worker opened the database with every table owned, as another module's factory does, "because the brief did not say what the list at open is for". The brief of P10-3d named the entry point and the store model, and its code needed no change in behaviour.

### 8. Give a refusal its own error, and test that a plain failure is not that error

In P10-2a the cause was "An error type that did not tell a refusal from a failure of the database, so the boundary's tests passed for a wrong reason", and the fresh review found the same fault once more in the lead's later tests. Since then "a refusal has its own error and a test that the database's failure is another; a boundary test uses an input the database would accept".

### 9. "The worker never saw it" names every way in

No copy of the repository the Java worker had held a file of another app. Its briefs were written by a lead who knows all three apps, and they quoted the runtime page's rules word for word, because the tests cite that page and the worker did not hold it. A check refused a brief that named an identifier found only in another app. Two names in the Java code still followed a brief's words (`RefusingReceiptStore`, `ReceiptStatements`). So [the result](worker-records.md#the-java-experiments-result) claims that the worker never saw another app's code, and says beside it that the worker did read the lead's words.

## What a brief held at the end

Gathered from the rows named above (P10-1b, P10-2a, P10-2b, P10-3c, P10-3d, P10-4a to P10-4c):

- the files to read, by name, as the first step, and nothing else;
- every rule quoted, named as its page names it;
- the face's names and member types, and the existing types the worker calls;
- what the checks refuse;
- the entry point and the model to follow, by name, and the places to change as a numbered list;
- when to stop: at a test that looks wrong, and after one failed fix.

## What these rules do not show

The limits are the result's own. It is one run with one model, one slice and one lead. The lead who wrote the briefs and the tests also counted the findings of each job, and the lead's own cost in tokens and time was not measured. The C# port and the Java app used the same model, so nothing here compares models.
