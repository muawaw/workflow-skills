# Batch validation in Python

## Task

Validate a batch of records. Each record needs an ID and a positive amount. Return a result for each row before any records are saved.

## Before

```python
for row in rows:
    if not row["id"] or row["amount"] <= 0:
        raise ValueError("Invalid row")
    save_record(row)
```

## After

```python
from dataclasses import dataclass
from typing import TypedDict


class Record(TypedDict):
    id: str
    amount: float


@dataclass(frozen=True)
class RowResult:
    index: int
    valid: bool
    message: str


def validate_records(records: list[Record]) -> list[RowResult]:
    results = []
    for index, record in enumerate(records):
        message = ""
        if not record["id"].strip():
            message = "Record ID is required"
        elif not record["amount"] > 0:
            message = "Amount must be greater than zero"

        results.append(RowResult(index, not message, message))
    return results
```

## What changes

The function returns a result for every row and leaves persistence to the caller. The caller can show the results, then save only after its confirmation and transaction rules pass.
