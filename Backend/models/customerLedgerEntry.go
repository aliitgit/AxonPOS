package models

import "database/sql"

// CustomerBalanceResponse ملخص حساب الزبون المعروض في الواجهة
type CustomerBalanceResponse struct {
	CustomerID     int      `json:"customer_id"`
	IsPermanent    bool     `json:"is_permanent"`
	HasAccount     bool     `json:"has_account"`
	OpeningBalance float64  `json:"opening_balance"`
	CurrentBalance float64  `json:"current_balance"`
	CreditLimit    *float64 `json:"credit_limit"`
}

// GetCustomerBalanceSummary يرجع ملخص حساب الزبون.
// الموجب = على الزبون (دين لنا)، السالب = لصالح الزبون.
// يرجع sql.ErrNoRows إذا الزبون غير موجود أو محذوف.
func GetCustomerBalanceSummary(db *sql.DB, customerID int) (CustomerBalanceResponse, error) {
	res := CustomerBalanceResponse{CustomerID: customerID}

	err := db.QueryRow(
		`SELECT is_permanent FROM dbo.Customers WHERE id = @p1 AND is_deleted = 0`,
		customerID,
	).Scan(&res.IsPermanent)
	if err != nil {
		return res, err
	}
	if !res.IsPermanent {
		return res, nil
	}

	var creditLimit sql.NullFloat64
	err = db.QueryRow(
		`SELECT opening_balance, current_balance, credit_limit
		   FROM dbo.customerAccounts
		  WHERE customer_id = @p1 AND is_active = 1`,
		customerID,
	).Scan(&res.OpeningBalance, &res.CurrentBalance, &creditLimit)
	if err == sql.ErrNoRows {
		return res, nil
	}
	if err != nil {
		return res, err
	}

	res.HasAccount = true
	if creditLimit.Valid {
		limit := creditLimit.Float64
		res.CreditLimit = &limit
	}
	return res, nil
}