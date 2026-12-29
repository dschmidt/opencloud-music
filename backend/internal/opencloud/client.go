// Package opencloud talks to OpenCloud with the credentials of the incoming
// request: to the Graph API, and over WebDAV for the files.
package opencloud

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"

	libregraph "github.com/opencloud-eu/libre-graph-api-go"
	"github.com/opencloud-eu/opencloud/pkg/log"

	"github.com/dschmidt/opencloud-music/internal/auth"
)

var (
	// ErrUnauthorized is returned when OpenCloud rejects the credentials.
	ErrUnauthorized = errors.New("opencloud: unauthorized")
	// ErrNotFound is returned when there is no such item, or the user may not see it.
	ErrNotFound = errors.New("opencloud: not found")
	// ErrTooLarge is returned for a file with more than MaxFileSize.
	ErrTooLarge = errors.New("opencloud: file is too large")
	// ErrConflict is returned when a file changed in the meantime, or its name is
	// taken.
	ErrConflict = errors.New("opencloud: conflict")
	// ErrProcessing is returned for a file that OpenCloud still processes after a write.
	ErrProcessing = errors.New("opencloud: file is still being processed")
)

// Client sends requests to one OpenCloud.
type Client struct {
	http    *http.Client
	baseURL string
	logger  log.Logger
}

// New returns a client for the OpenCloud at baseURL. insecure accepts
// self-signed certificates.
func New(baseURL string, insecure bool, logger log.Logger) *Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	if insecure {
		transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} //nolint:gosec // opt-in for dev
	}
	return &Client{
		http:    &http.Client{Transport: transport},
		baseURL: strings.TrimRight(baseURL, "/"),
		logger:  logger,
	}
}

// DialWith sets how the client reaches OpenCloud, for a host that needs its own way.
func (c *Client) DialWith(dial func(ctx context.Context, network, address string) (net.Conn, error)) {
	c.http.Transport.(*http.Transport).DialContext = dial
}

// Username returns the name of the current user. It doesn't use libregraph.User,
// which fails for properties that a newer OpenCloud adds.
func (c *Client) Username(ctx context.Context) (string, error) {
	var user struct{ OnPremisesSamAccountName string }
	err := c.graph(ctx, http.MethodGet, "/v1.0/me", nil, &user)
	return user.OnPremisesSamAccountName, err
}

// Roles returns the name of the current user and the IDs of their roles.
func (c *Client) Roles(ctx context.Context) (username string, roleIDs []string, err error) {
	var user struct {
		OnPremisesSamAccountName string
		AppRoleAssignments       []struct{ AppRoleID string }
	}
	err = c.graph(ctx, http.MethodGet, "/v1.0/me?$expand=appRoleAssignments", nil, &user)
	for _, assignment := range user.AppRoleAssignments {
		roleIDs = append(roleIDs, assignment.AppRoleID)
	}
	return user.OnPremisesSamAccountName, roleIDs, err
}

// GetDriveItem returns the file with the given resource ID, which looks like
// `<storage>$<space>!<item>`.
func (c *Client) GetDriveItem(ctx context.Context, id string) (*libregraph.DriveItem, error) {
	if !strings.Contains(id, "!") {
		return nil, ErrNotFound
	}
	return c.item(ctx, id)
}

// GetFolder returns the folder with the given resource ID. The ID of a space
// stands for its root.
func (c *Client) GetFolder(ctx context.Context, id string) (*libregraph.DriveItem, error) {
	item, err := c.item(ctx, id)
	if err != nil {
		return nil, err
	}
	if item.Folder == nil && item.Root == nil {
		return nil, ErrNotFound
	}
	return item, nil
}

// Children returns the files and folders in a folder.
func (c *Client) Children(ctx context.Context, id string) ([]libregraph.DriveItem, error) {
	path, err := itemPath(id)
	if err != nil {
		return nil, err
	}
	var list struct{ Value []libregraph.DriveItem }
	err = c.graph(ctx, http.MethodGet, path+"/children", nil, &list)
	return list.Value, err
}

func (c *Client) item(ctx context.Context, id string) (*libregraph.DriveItem, error) {
	path, err := itemPath(id)
	if err != nil {
		return nil, err
	}
	item := &libregraph.DriveItem{}
	return item, c.graph(ctx, http.MethodGet, path, nil, item)
}

func itemPath(id string) (string, error) {
	drive, _, _ := strings.Cut(id, "!")
	if drive == "" || !strings.ContainsAny(id, "!$") {
		return "", ErrNotFound
	}
	return "/v1.0/drives/" + url.PathEscape(drive) + "/items/" + url.PathEscape(id), nil
}

// Space is a place that holds files, like the personal space of a user.
type Space struct {
	ID        string
	Name      string
	DriveType string
	Root      struct {
		WebDavURL string
		Deleted   *struct{}
	}
}

// Spaces returns the personal space and the project spaces of the user, without
// the disabled ones.
func (c *Client) Spaces(ctx context.Context) ([]Space, error) {
	var list struct{ Value []Space }
	if err := c.graph(ctx, http.MethodGet, "/v1.0/me/drives", nil, &list); err != nil {
		return nil, err
	}
	return slices.DeleteFunc(list.Value, func(s Space) bool {
		return s.DriveType != "personal" && s.DriveType != "project" || s.Root.Deleted != nil
	}), nil
}

// ServeFile answers r with the file that has the given resource ID. It forwards
// range and conditional headers, so that players can seek and don't load
// unchanged files again. query asks for something other than the file itself,
// like a preview. An error means that nothing has been written to w yet.
func (c *Client) ServeFile(w http.ResponseWriter, r *http.Request, id string, query url.Values) error {
	if !strings.Contains(id, "!") {
		return ErrNotFound
	}
	header := http.Header{}
	copyHeaders(header, r.Header, "Range", "If-Range", "If-Modified-Since", "If-None-Match")
	resp, err := c.read(r.Context(), davPath(id)+"?"+query.Encode(), header)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()

	copyHeaders(w.Header(), resp.Header,
		"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified")
	// A browser that renders the file runs its scripts on the origin of
	// OpenCloud Web.
	disposition := resp.Header.Get("Content-Disposition")
	if !strings.HasPrefix(strings.ToLower(disposition), "attachment") {
		disposition = "attachment"
	}
	w.Header().Set("Content-Disposition", disposition)
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
	return nil
}

// graph calls the Graph API with in as the body, if there is one, and decodes
// the answer into out.
func (c *Client) graph(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	resp, err := c.do(ctx, method, "/graph"+path, http.Header{"Content-Type": {"application/json"}}, body)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return fmt.Errorf("opencloud: %s %s: %w", method, path, err)
	}
	return nil
}

func (c *Client) do(ctx context.Context, method, path string, header http.Header, body io.Reader) (*http.Response, error) {
	creds, ok := auth.FromContext(ctx)
	if !ok {
		return nil, errors.New("opencloud: no credentials on the request")
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, body)
	if err != nil {
		return nil, err
	}
	req.Header = header
	creds.Authorize(req)
	setInitiator(req)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("opencloud: %w", err)
	}
	switch resp.StatusCode {
	case http.StatusOK, http.StatusCreated, http.StatusNoContent, http.StatusPartialContent, http.StatusNotModified, http.StatusRequestedRangeNotSatisfiable:
		return resp, nil
	}
	_ = resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusUnauthorized:
		return nil, ErrUnauthorized
	case http.StatusNotFound:
		return nil, ErrNotFound
	case http.StatusMethodNotAllowed, http.StatusConflict, http.StatusPreconditionFailed:
		return nil, ErrConflict
	case http.StatusTooEarly:
		return nil, ErrProcessing
	}
	return nil, fmt.Errorf("opencloud: %s %s: %s", method, path, resp.Status)
}

func copyHeaders(dst, src http.Header, names ...string) {
	for _, name := range names {
		if v := src.Get(name); v != "" {
			dst.Set(name, v)
		}
	}
}
