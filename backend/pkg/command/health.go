package command

import (
	"fmt"
	"net/http"

	"github.com/opencloud-eu/opencloud/pkg/config/configlog"
	"github.com/spf13/cobra"

	"github.com/dschmidt/opencloud-music/pkg/config"
	"github.com/dschmidt/opencloud-music/pkg/config/parser"
)

// Health asks the debug server of a running service whether it is healthy.
func Health(cfg *config.Config) *cobra.Command {
	return &cobra.Command{
		Use:   "health",
		Short: "check health status",
		PreRunE: func(cmd *cobra.Command, args []string) error {
			return configlog.ReturnError(parser.ParseConfig(cfg))
		},
		RunE: func(cmd *cobra.Command, args []string) error {
			err := checkHealth(cfg.Debug.Addr)
			if err != nil {
				cmd.PrintErrln(err)
			}
			return err
		},
	}
}

func checkHealth(debugAddr string) error {
	resp, err := http.Get("http://" + debugAddr + "/healthz")
	if err != nil {
		return fmt.Errorf("no answer from the debug server: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("the service is not healthy: %s", resp.Status)
	}
	return nil
}
