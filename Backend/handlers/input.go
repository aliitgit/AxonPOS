package handlers

import (
	"math"
	"net/http"
	"strings"
	"unicode/utf16"
)

// SQL Server nvarchar lengths count UTF-16 code units, not UTF-8 bytes.
func fits(s string, limit int) bool {
	for _, r := range s {
		limit -= utf16.RuneLen(r)
		if limit < 0 {
			return false
		}
	}
	return true
}

func nameOK(w http.ResponseWriter, name *string, limit int) bool {
	*name = strings.TrimSpace(*name)
	if *name == "" || !fits(*name, limit) {
		saleJSONError(w, 400, "أدخل اسماً ضمن الطول المسموح")
		return false
	}
	return true
}
func optionalText(w http.ResponseWriter, v *string, limit int, field string) bool {
	if v == nil {
		return true
	}
	*v = strings.TrimSpace(*v)
	if !fits(*v, limit) {
		saleJSONError(w, 400, field+" يتجاوز الطول المسموح")
		return false
	}
	return true
}

func decimal4(v float64) bool {
	return math.Abs(v) < 1e14 && math.Abs(v-math.Round(v*1e4)/1e4) < 1e-9
}
func round4(v float64) float64 { return math.Round(v*1e4) / 1e4 }
