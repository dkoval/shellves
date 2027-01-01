# Contributing to Shellves

For bugs, include the smallest example that reproduces the problem and describe what you expected. For features, explain the task you want to accomplish. Follow [Security](SECURITY.md) for suspected vulnerabilities.

## Work locally

Create a branch for one change. From the repository root, use a POSIX shell and Python 3.11 or newer.

```sh
./setup.sh
python3 -B -m unittest discover -s tests -p 'test_*.py'
```

Run `./shellves demo` for synthetic data or `./shellves preview` to try your own links. Stop either with Control-C. The [developer guide](docs/development.md) covers browser tests, Linux checks and artwork.

## Send a pull request

- Follow the style of nearby code. Keep the Python runtime dependency-free beyond the standard library and maintain keyboard access and working links with JavaScript disabled.
- Add a regression test for a bug or cover the new behavior. Update the relevant docs and examples.
- Use synthetic data for fixtures and screenshots. Check the diff for real hostnames, paths, credentials and generated output.
- Explain the change, list the checks you ran and mention any checks you skipped.

## Using AI coding assistants

If you use a coding assistant, point it to [AGENTS.md](AGENTS.md) for the project layout, local commands and privacy guidelines. Review generated changes and run the same checks before submitting.
