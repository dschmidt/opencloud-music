package graph

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
)

var (
	// ErrUnauthorized is returned when OpenCloud rejects the credentials.
	ErrUnauthorized = errors.New("graph: unauthorized")
	// ErrNotFound is returned when there is no such item, or the user may not see it.
	ErrNotFound = errors.New("graph: not found")
)

// GetMe resolves the current user via GET /graph/v1.0/me. The app
// token from the request context is used as the Bearer credential.
func (c *Client) GetMe(ctx context.Context) (*libregraph.User, error) {
	authed, err := c.authCtx(ctx)
	if err != nil {
		return nil, err
	}
	user, httpResp, err := c.api.MeUserApi.GetOwnUser(authed).Execute()
	if httpResp != nil && httpResp.StatusCode == http.StatusUnauthorized {
		return nil, ErrUnauthorized
	}
	if err != nil {
		return nil, fmt.Errorf("graph: GET /me: %w", err)
	}
	return user, nil
}
