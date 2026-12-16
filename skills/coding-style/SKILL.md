---
name: coding-style
description: Apply clear, maintainable coding conventions when creating, changing, or reviewing code. Adapt to the repository, language idioms, and explicit task requirements. Use for general implementation work across languages.
---

# Coding style

Use this skill as a set of defaults. First inspect the relevant code and project guidance. Follow the established patterns, language idioms, formatter, and tests unless the user asks for a deliberate change. Prefer the smallest clear change that fully meets the task.

## Work with the codebase

- Read enough surrounding code to understand the existing design and the callers affected by a change.
- Organize code around cohesive responsibilities. Keep entry points focused on input checks and orchestration. Split modules when that makes responsibilities clearer, not to satisfy a fixed file layout.
- Use names that explain the domain and action. Follow local naming conventions for functions, types, constants, and collections.
- Make important distinctions visible in types and names, such as a single record versus a collection, input versus derived state, or local versus shared state. Use the language's normal type conventions.
- Keep code idiomatic. Do not impose naming prefixes, file layouts, type suffixes, or syntax from another language.

## Inputs, errors, and data changes

- Validate required inputs and incompatible options before side effects begin.
- Return or report actionable errors through the patterns used by the project. Preserve enough detail for a caller or user to correct the input.
- Handle each row independently when a batch needs partial results. Include a stable row identity, an outcome, and a useful message.
- For bulk or high-impact writes, prepare and validate changes before committing them. Show a preview and ask for confirmation when the operation is destructive, difficult to reverse, or externally consequential.
- Use transactions, rollback, idempotency, and locks when the storage system and concurrency risks require them. Do not add ceremonial persistence wrappers where the existing API already guarantees atomicity.
- Load reusable reference data before a loop when repeated lookups would cause avoidable I/O. Update records by explicit keys, not incidental loop state.
- Keep data-preparation and persistence filters consistent. Do not send empty or invalid payloads to write APIs.

## Comments and maintenance

- Write identifiers and technical comments in English unless the repository has a different convention. Keep user-facing text and domain explanations in the language appropriate to the product and audience.
- Comment on non-obvious intent, constraints, or domain rules. Let clear code explain routine operations.
- Prefer version control history for change tracking. Add author headers, dated change markers, or section dividers only when the codebase or user explicitly requires them.
- Remove obsolete debug statements and dead code when it is safe and within the task scope. Do not preserve commented-out code as a substitute for version history.

## Verification

- Test behavior at the highest useful seam, using existing project patterns.
- Cover relevant success, invalid-input, and failure cases. Add cases for edge conditions introduced by the change.
- Run the narrowest relevant formatter, type check, build, or test command. Report anything that could not be run.

## Working with other skills

This skill guides code structure and implementation defaults. Follow repository instructions and the user's task when they differ.

- Ponytail can narrow a change to the smallest working solution. Keep the validation and error handling needed for correctness.
- Caveman shapes chat responses. Humanizer and copywriting skills shape prose. They do not change code behavior or project naming rules.
- Antislop, Impeccable, and Generative UI guide interface design and interaction. Use them with this skill for UI work; they own visual direction, accessibility, responsive behavior, and interaction.
- Matt-Pocock's TypeScript guidance can refine TypeScript choices. Follow the repository's TypeScript configuration and conventions.

## Language examples

The linked examples compare one batch-validation task across five languages. They demonstrate the same intent using each language's idioms. They are references, not templates to copy without checking the target project.

- [ABAP](../../docs/coding-style/examples/abap.md)
- [Python](../../docs/coding-style/examples/python.md)
- [Go](../../docs/coding-style/examples/go.md)
- [Rust](../../docs/coding-style/examples/rust.md)
- [TypeScript and JSX](../../docs/coding-style/examples/typescript-jsx.md)
- [Interactive examples](../../docs/index.html)
