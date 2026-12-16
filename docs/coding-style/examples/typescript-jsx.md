# Batch validation in TypeScript

## Task

Validate a batch of records. Each record needs an ID and a positive amount. Return a result for each row before any records are saved.

## Before

```typescript
for (const record of records) {
  if (!record.id || record.amount <= 0) {
    throw new Error("Invalid row");
  }
  await saveRecord(record);
}
```

## After

```tsx
type RecordInput = {
  id: string;
  amount: number;
};

type RowResult = {
  index: number;
  valid: boolean;
  message: string;
};

function validateRecords(records: RecordInput[]): RowResult[] {
  return records.map((record, index) => {
    let message = "";
    if (!record.id.trim()) {
      message = "Record ID is required";
    } else if (!(record.amount > 0)) {
      message = "Amount must be greater than zero";
    }

    return { index, valid: message === "", message };
  });
}

function ValidationResults({ results }: { results: RowResult[] }) {
  return (
    <ul>
      {results.map((result) => (
        <li key={result.index}>
          <strong>{result.valid ? "Valid" : "Error"}</strong>
          {result.message && <span>: {result.message}</span>}
        </li>
      ))}
    </ul>
  );
}
```

## What changes

Validation returns row results before persistence. The JSX view gives each row a readable status, and the UI can offer a separate save action when the batch is valid.
