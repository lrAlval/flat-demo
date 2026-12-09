# Issue template

Ticket body format, adapted from the Dead-Air board. Map issues keep the wayfinder map format (`issue-tracker.md`).

Labels: one each of `appetite:` (small/medium/large), `type:`, `hill:` (figuring-out/execution), `model:` (cheap/mid/strong), `lane:` (systems/world/shared), `area:` (scene/ui/data/content), plus the `wayfinder:` type.

```markdown
> **Depends on #<n>** (<why>). Blocks #<n>.   <- omit when none; native dependencies stay canonical

## Goal
One paragraph: the outcome for the user or the project, not the work.

## Solution Summary
How it will be done, in a few sentences. Name the existing code it extends.

## Requirements
1. Numbered, testable statements.

## Acceptance Criteria
AC1. Given <state>, when <action>, then <observable result>.

## Out of Scope
- What this ticket deliberately does not do, with where it goes instead.

## Implementation Notes
- Seams: files and symbols to touch or reuse.
- Validation: which of `npm run test:cli`, `validate`, `build`, `apartment -- test` prove it.

## Visual Reference
None, or the image or screenshot to match.
```
