# Batch validation in Rust

## Task

Validate a batch of records. Each record needs an ID and a positive amount. Return a result for each row before any records are saved.

## Before

```rust
for record in records {
    if record.id.is_empty() || record.amount <= 0.0 {
        return Err("invalid row");
    }
    save_record(record)?;
}
```

## After

```rust
struct Record {
    id: String,
    amount: f64,
}

struct RowResult {
    index: usize,
    valid: bool,
    message: String,
}

fn validate_records(records: &[Record]) -> Vec<RowResult> {
    records
        .iter()
        .enumerate()
        .map(|(index, record)| {
            let message = if record.id.trim().is_empty() {
                "Record ID is required"
            } else if !(record.amount > 0.0) {
                "Amount must be greater than zero"
            } else {
                ""
            };

            RowResult {
                index,
                valid: message.is_empty(),
                message: message.to_owned(),
            }
        })
        .collect()
}
```

## What changes

The function borrows the input records, returns one result per row, and performs no writes. The caller chooses how to preview results and start a transaction after the required confirmation.
