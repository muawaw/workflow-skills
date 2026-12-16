# Batch validation in Go

## Task

Validate a batch of records. Each record needs an ID and a positive amount. Return a result for each row before any records are saved.

## Before

```go
for _, row := range rows {
	if row.ID == "" || row.Amount <= 0 {
		return errors.New("invalid row")
	}
	if err := saveRecord(row); err != nil {
		return err
	}
}
```

## After

```go
type Record struct {
	ID     string
	Amount float64
}

type RowResult struct {
	Index   int
	Valid   bool
	Message string
}

func validateRecords(records []Record) []RowResult {
	results := make([]RowResult, 0, len(records))
	for index, record := range records {
		message := ""
		if strings.TrimSpace(record.ID) == "" {
			message = "Record ID is required"
		} else if !(record.Amount > 0) {
			message = "Amount must be greater than zero"
		}

		results = append(results, RowResult{
			Index:   index,
			Valid:   message == "",
			Message: message,
		})
	}
	return results
}
```

## What changes

The validation function returns a result for each row and has no persistence side effects. Add the standard-library `strings` import. The caller controls preview, confirmation, and saving.
