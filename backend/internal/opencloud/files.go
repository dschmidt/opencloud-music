package opencloud

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"time"
)

// MaxFileSize is the most that a file can have to be read or written as a whole.
const MaxFileSize = 5 << 20

// After a write OpenCloud processes a file and refuses to read it until it is done.
const (
	processingRetry   = 100 * time.Millisecond
	processingTimeout = 5 * time.Second
)

// davPath is where WebDAV has a file or folder: by its resource ID, or by names
// below that of a space or folder.
func davPath(id string, names ...string) string {
	path := "/dav/spaces/" + url.PathEscape(id)
	for _, name := range names {
		path += "/" + url.PathEscape(name)
	}
	return path
}

// read waits for a file that OpenCloud still processes.
func (c *Client) read(ctx context.Context, path string, header http.Header) (*http.Response, error) {
	resp, err := c.do(ctx, http.MethodGet, path, header, nil)
	for start := time.Now(); errors.Is(err, ErrProcessing) && time.Since(start) < processingTimeout; {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(processingRetry):
		}
		resp, err = c.do(ctx, http.MethodGet, path, header, nil)
	}
	return resp, err
}

// ReadFile returns the content of a file and its ETag. Names lead to one
// below the folder with the ID.
func (c *Client) ReadFile(ctx context.Context, id string, names ...string) (content []byte, etag string, err error) {
	resp, err := c.read(ctx, davPath(id, names...), http.Header{})
	if err != nil {
		return nil, "", err
	}
	defer func() { _ = resp.Body.Close() }()
	content, err = io.ReadAll(io.LimitReader(resp.Body, MaxFileSize+1))
	if err == nil && len(content) > MaxFileSize {
		return nil, "", ErrTooLarge
	}
	return content, resp.Header.Get("ETag"), err
}

// ReplaceFile writes a file, if it still has the given ETag. It fails with ErrConflict
// otherwise.
func (c *Client) ReplaceFile(ctx context.Context, etag string, content []byte, id string, names ...string) error {
	_, err := c.send(ctx, http.MethodPut, davPath(id, names...), http.Header{"If-Match": {etag}}, content)
	return err
}

// CreateFile writes a new file and returns its ID. It fails with ErrConflict if
// the name is taken, and with ErrNotFound if there is no such folder.
func (c *Client) CreateFile(ctx context.Context, space string, folder []string, name string, content []byte) (string, error) {
	path := davPath(space, append(slices.Clone(folder), name)...)
	// OpenCloud ignores If-None-Match when it writes a file.
	_, err := c.send(ctx, http.MethodHead, path, http.Header{}, nil)
	if err == nil {
		return "", ErrConflict
	}
	if !errors.Is(err, ErrNotFound) {
		return "", err
	}
	header, err := c.send(ctx, http.MethodPut, path, http.Header{}, content)
	if errors.Is(err, ErrConflict) {
		err = ErrNotFound
	}
	return header.Get("OC-FileId"), err
}

// CreateFolder creates a folder and those above it, unless they exist.
func (c *Client) CreateFolder(ctx context.Context, space string, folder []string) error {
	for i := range folder {
		_, err := c.send(ctx, "MKCOL", davPath(space, folder[:i+1]...), http.Header{}, nil)
		if err != nil && !errors.Is(err, ErrConflict) {
			return err
		}
	}
	return nil
}

func (c *Client) send(ctx context.Context, method, path string, header http.Header, content []byte) (http.Header, error) {
	if len(content) > MaxFileSize {
		return nil, ErrTooLarge
	}
	resp, err := c.do(ctx, method, path, header, bytes.NewReader(content))
	if err != nil {
		return nil, err
	}
	return resp.Header, resp.Body.Close()
}
