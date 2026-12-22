package opencloud

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
)

// MaxFileSize is the most that a file can have to be read or written as a whole.
const MaxFileSize = 5 << 20

// davPath is where WebDAV has a file or folder: by its resource ID, or by names
// below that of a space or folder.
func davPath(id string, names ...string) string {
	path := "/dav/spaces/" + url.PathEscape(id)
	for _, name := range names {
		path += "/" + url.PathEscape(name)
	}
	return path
}

// ReadFile returns the content of a file and its ETag.
func (c *Client) ReadFile(ctx context.Context, id string) (content []byte, etag string, err error) {
	resp, err := c.do(ctx, http.MethodGet, davPath(id), http.Header{}, nil)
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

// MayWrite tells whether the user may change the content of a file. The Graph API
// says so for the hits of a search only.
func (c *Client) MayWrite(ctx context.Context, id string) (bool, error) {
	const query = `<propfind xmlns="DAV:"><prop><permissions xmlns="http://owncloud.org/ns"/></prop></propfind>`
	resp, err := c.do(ctx, "PROPFIND", davPath(id), http.Header{"Depth": {"0"}}, strings.NewReader(query))
	if err != nil {
		return false, err
	}
	defer func() { _ = resp.Body.Close() }()
	var found struct {
		Permissions string `xml:"response>propstat>prop>permissions"`
	}
	err = xml.NewDecoder(resp.Body).Decode(&found)
	return strings.Contains(found.Permissions, "W"), err
}

// ReplaceFile writes a file, if it still has the given ETag.
func (c *Client) ReplaceFile(ctx context.Context, id, etag string, content []byte) error {
	_, err := c.send(ctx, http.MethodPut, davPath(id), http.Header{"If-Match": {etag}}, content)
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

// Rename changes the name of a file. It fails with ErrConflict if the name is
// taken.
func (c *Client) Rename(ctx context.Context, id, folderID, name string) error {
	_, err := c.send(ctx, "MOVE", davPath(id), http.Header{
		"Destination": {c.baseURL + davPath(folderID, name)}, "Overwrite": {"F"},
	}, nil)
	return err
}

// Delete moves a file to the trash.
func (c *Client) Delete(ctx context.Context, id string) error {
	_, err := c.send(ctx, http.MethodDelete, davPath(id), http.Header{}, nil)
	return err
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
