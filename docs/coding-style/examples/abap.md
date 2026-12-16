# Batch validation in ABAP

## Task

Validate a batch of records. Each record needs an ID and a positive amount. Return a result for each row before any records are saved.

## Before

```abap
LOOP AT lt_rows INTO DATA(ls_row).
  IF ls_row-id IS INITIAL OR ls_row-amount <= 0.
    MESSAGE 'Invalid row' TYPE 'E'.
  ENDIF.

  INSERT zrecord FROM ls_row.
ENDLOOP.
```

## After

```abap
TYPES: BEGIN OF ty_row_result,
         row_index TYPE i,
         status    TYPE char10,
         message   TYPE string,
       END OF ty_row_result.

DATA lt_results TYPE STANDARD TABLE OF ty_row_result WITH EMPTY KEY.

LOOP AT lt_rows INTO DATA(ls_row) INDEX INTO DATA(lv_index).
  DATA lv_message TYPE string.
  CLEAR lv_message.

  IF ls_row-id IS INITIAL.
    lv_message = 'Record ID is required'.
  ELSEIF ls_row-amount <= 0.
    lv_message = 'Amount must be greater than zero'.
  ENDIF.

  APPEND VALUE #(
    row_index = lv_index
    status    = COND #( WHEN lv_message IS INITIAL THEN 'valid' ELSE 'error' )
    message   = lv_message
  ) TO lt_results.
ENDLOOP.
```

## What changes

The validation pass reports a result per row and does not write data. In an application, a separate action can save the validated batch after the required user confirmation and transaction checks.
