# Coding-style example format

The interactive page reads one Markdown example per language. Each file uses these headings:

````markdown
# Batch validation in <language>

## Task
<One paragraph describing the shared example.>

## Before
```<language>
<A less safe or less clear approach.>
```

## After
```<language>
<An idiomatic version that applies the skill.>
```

## What changes
<One paragraph describing the behavior and trade-offs.>
````

To add a language, create an example file using this structure, then add its language value to the selector and the language map in the interactive page script. The page uses the `Task`, `Before`, `After`, and `What changes` sections to render the selected example.
