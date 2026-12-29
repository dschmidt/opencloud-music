package command

import (
	"fmt"
	"io/fs"
	"os/signal"

	"github.com/opencloud-eu/opencloud/pkg/runner"
	"github.com/spf13/cobra"

	"github.com/dschmidt/opencloud-music/internal/shell"
	"github.com/dschmidt/opencloud-music/pkg/config"
)

// Shell serves OpenCloud Web with the Music app as a standalone player, as the desktop app does.
func Shell(cfg *config.Config) *cobra.Command {
	var addr, web, music, musicEntry, cast, castEntry, serverURL, publicURL string
	var insecure bool
	command := &cobra.Command{
		Use:   "shell",
		Short: "serve the Music app as a standalone player, as the desktop app does",
		RunE: func(cmd *cobra.Command, args []string) error {
			options := shell.Options{MusicEntry: musicEntry, CastEntry: castEntry, ServerURL: serverURL, URL: publicURL, Insecure: insecure}
			var err error
			if options.Web, err = shell.Dir("--web", web); err != nil {
				return err
			}
			if musicEntry == "" {
				var files fs.FS
				if files, err = shell.Dir("--music", music); err != nil {
					return err
				}
				options.Music = files
			}
			if cast != "" && castEntry == "" {
				if options.Cast, err = shell.Dir("--cast", cast); err != nil {
					return err
				}
			}
			origin, err := shell.Start(addr, options)
			if err != nil {
				return err
			}
			_, _ = fmt.Fprintln(cmd.OutOrStdout(), origin)
			ctx, cancel := signal.NotifyContext(cmd.Context(), runner.StopSignals...)
			defer cancel()
			<-ctx.Done()
			return nil
		},
	}
	command.Flags().StringVar(&addr, "addr", "127.0.0.1:9290", "address to listen on")
	command.Flags().StringVar(&web, "web", "", "folder with a build of OpenCloud Web")
	command.Flags().StringVar(&music, "music", "", "folder with a build of the Music app")
	command.Flags().StringVar(&musicEntry, "music-entry", "", "URL of the remote entry of a Music app served elsewhere, instead of --music")
	command.Flags().StringVar(&cast, "cast", "", "folder with a build of the Cast app, for playing on other devices")
	command.Flags().StringVar(&castEntry, "cast-entry", "", "URL of the remote entry of a Cast app served elsewhere, instead of --cast")
	command.Flags().StringVar(&serverURL, "server-url", "", "music server filled in on the sign-in page")
	command.Flags().StringVar(&publicURL, "url", "", "URL the shell is reached at, when a proxy sits in front of it")
	command.Flags().BoolVar(&insecure, "insecure", false, "skip the verification of the certificates of music servers, for self-signed ones in dev")
	return command
}
