package command

import (
	"fmt"

	"github.com/opencloud-eu/opencloud-music/pkg/config"
	"github.com/opencloud-eu/opencloud-music/pkg/version"
	"github.com/spf13/cobra"
)

// Version prints the service version.
func Version(_ *config.Config) *cobra.Command {
	return &cobra.Command{
		Use:   "version",
		Short: "print the version of this binary",
		RunE: func(cmd *cobra.Command, args []string) error {
			fmt.Println("opencloud-music " + version.String)
			return nil
		},
	}
}
