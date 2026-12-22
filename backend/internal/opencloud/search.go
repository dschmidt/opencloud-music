package opencloud

import (
	"context"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
)

// Search describes a search for files.
type Search struct {
	Query string // in KQL
	From  int
	Size  int
	// Fresh passes the cache of OpenCloud, which keeps an answer for as long as the
	// same search comes again within a second. It finds up to freshSizes more files
	// than Size.
	Fresh bool
	// SortBy lists fields, descending with a leading "-". Without any the order
	// is arbitrary.
	SortBy []string
	// Filters narrow the result like Query, see Exactly.
	Filters      []string
	Aggregations []libregraph.AggregationOption
}

// freshSizes is how many sizes the searches take turns in to differ.
const freshSizes = 100

// Result is what a search found. Files holds the requested page, Total and
// Aggregations cover every match.
type Result struct {
	Files        []*libregraph.DriveItem
	Total        int
	Aggregations []libregraph.SearchAggregation
}

// Search finds files.
func (c *Client) Search(ctx context.Context, search Search) (*Result, error) {
	if search.Fresh {
		search.Size += int(c.freshSearches.Add(1) % freshSizes)
	}
	req := libregraph.NewSearchRequest([]string{"driveItem"}, *libregraph.NewSearchQuery(search.Query))
	req.From = new(int32(search.From))
	req.Size = new(int32(search.Size))
	req.AggregationFilters = search.Filters
	req.Aggregations = search.Aggregations
	for _, field := range search.SortBy {
		name, descending := strings.CutPrefix(field, "-")
		prop := libregraph.NewSortProperty(name)
		prop.SetIsDescending(descending)
		req.SortProperties = append(req.SortProperties, *prop)
	}

	var resp libregraph.SearchQuery200Response
	body := libregraph.NewSearchQueryRequest([]libregraph.SearchRequest{*req})
	if err := c.graph(ctx, http.MethodPost, "/v1beta1/search/query", body, &resp); err != nil {
		return nil, fmt.Errorf("search for %q: %w", search.Query, err)
	}
	result := &Result{}
	if len(resp.Value) > 0 && len(resp.Value[0].HitsContainers) > 0 {
		found := resp.Value[0].HitsContainers[0]
		result.Total = int(found.GetTotal())
		result.Aggregations = found.Aggregations
		for _, hit := range found.Hits {
			if hit.Resource != nil {
				result.Files = append(result.Files, hit.Resource)
			}
		}
	}
	c.logger.Debug().Str("query", search.Query).Strs("filters", search.Filters).
		Int("files", len(result.Files)).Int("total", result.Total).Msg("search")
	return result, nil
}

// Quote turns a value into a KQL string.
func Quote(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
}

// Exactly returns a filter for the files whose field has this very value. KQL
// ignores case and takes an asterisk for a wildcard.
func Exactly(field, value string) string {
	return field + `:"ǂǂ` + hex.EncodeToString([]byte(value)) + `"`
}

// Terms groups the found files by the values of a field, in alphabetical order,
// and each group by the given aggregations.
func Terms(field string, subs ...libregraph.AggregationOption) libregraph.AggregationOption {
	order := libregraph.NewBucketDefinition("keyAsString")
	order.SetIsDescending(false)
	order.SetMinimumCount(1)
	opt := libregraph.NewAggregationOption(field)
	opt.SetBucketDefinition(*order)
	opt.LibreGraphSubAggregations = subs
	return *opt
}

// Sum adds up the values of a field.
func Sum(field string) libregraph.AggregationOption {
	return metric(field, "sum")
}

// Max finds the highest value of a field.
func Max(field string) libregraph.AggregationOption {
	return metric(field, "max")
}

func metric(field, kind string) libregraph.AggregationOption {
	opt := libregraph.NewAggregationOption(field)
	opt.SetLibreGraphMetricDefinition(*libregraph.NewMetricDefinition(kind))
	return *opt
}

// Buckets returns the groups of Terms, without the one for an empty value.
func Buckets(aggs []libregraph.SearchAggregation, field string) []libregraph.SearchBucket {
	var buckets []libregraph.SearchBucket
	for _, a := range aggs {
		if a.GetField() != field {
			continue
		}
		for _, b := range a.Buckets {
			if b.GetKey() != "" {
				buckets = append(buckets, b)
			}
		}
	}
	return buckets
}

// MetricOf returns the result of Sum or Max.
func MetricOf(aggs []libregraph.SearchAggregation, field string) float64 {
	for _, a := range aggs {
		if a.GetField() == field {
			metric := a.GetLibreGraphMetric()
			return metric.GetValue()
		}
	}
	return 0
}
