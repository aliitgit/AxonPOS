package handlers

import "testing"

func TestDerivedAmounts(t *testing.T) {
	items := []SaleItemRequest{{ItemID: 1, PackagingID: 2, Quantity: 2, UnitPrice: 30, Discount: 5, LineTotal: 9999}}
	gross, net, ok := calculateSale(items, 10, false)
	if !ok || gross != 60 || net != 50 || items[0].LineTotal != 55 {
		t.Fatal("trusted supplied total")
	}
	for _, discount := range []float64{-1, 4, 61} {
		if _, _, ok := calculateSale(items, discount, false); ok {
			t.Fatal("invalid discount accepted")
		}
	}
	if validateImageDataURL("data:image/png;base64,aW52YWxpZA==") {
		t.Fatal("invalid image")
	}
}
