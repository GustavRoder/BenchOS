package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const cliVersion = "0.1.0"

const (
	defaultWorkspaceRoot = "/workspace"
	memoryDirName        = "memory"
	defaultUserSkillsDir = "/home/agent/.pi/agent/skills"
	defaultSharedSkills  = "/opt/benchos/shared-skills"
)

type listEntry struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	Type       string `json:"type"`
	SizeBytes  int64  `json:"sizeBytes"`
	ModifiedAt string `json:"modifiedAt"`
}

func main() {
	if len(os.Args) < 2 {
		printUsage()
		exitError("missing command")
	}

	cmd := os.Args[1]
	switch cmd {
	case "help", "--help", "-h":
		printUsage()
	case "version", "--version", "-v":
		fmt.Println(cliVersion)
	case "whoami":
		must(runWhoAmI())
	case "health":
		must(runHealth())
	case "workspace":
		must(runWorkspace(os.Args[2:]))
	case "memory":
		must(runMemory(os.Args[2:]))
	case "api":
		must(runAPI(os.Args[2:]))
	case "search":
		must(runSearch(os.Args[2:]))
	case "capabilities":
		must(runCapabilities(os.Args[2:]))
	case "exec":
		must(runExec(os.Args[2:]))
	case "skills":
		must(runSkills(os.Args[2:]))
	case "web":
		must(runWeb(os.Args[2:]))
	case "snapgene":
		must(runSnapgene(os.Args[2:]))
	case "notion":
		must(runNotion(os.Args[2:]))
	case "plasmidsaurus":
		must(runPlasmidsaurus(os.Args[2:]))
	case "quartzy":
		must(runQuartzy(os.Args[2:]))
	case "codon-optimize":
		must(runCodonOptimize(os.Args[2:]))
	case "twist-order":
		must(runTwistOrder(os.Args[2:]))
	case "zebra":
		must(runZebra(os.Args[2:]))
	default:
		printUsage()
		exitError(fmt.Sprintf("unknown command: %s", cmd))
	}
}

func printUsage() {
	usage := `BenchOS CLI

Usage:
  benchos-cli help
  benchos-cli version
  benchos-cli whoami
  benchos-cli health
  benchos-cli workspace <ls|read|write|append|mkdir> [options]
  benchos-cli memory <ensure|remember|note|show> [options]
  benchos-cli api --path /api/... [--method GET] [--body JSON | --stdin-body]
  benchos-cli api --path /api/... --method POST --file workspace/path [--file-field file] [--form key=value]
  benchos-cli search <entries|registry> [options]
  benchos-cli capabilities <list|install> [options]
  benchos-cli exec --capability <name> [--cwd path] [--timeout-ms N] -- <args...>
  benchos-cli skills <list|create|request-share> [options]
  benchos-cli web <allowlist|fetch> [options]
  benchos-cli snapgene <parse-workspace|seqviz|compute-proteins> [options]
  benchos-cli notion <search|page|read|databases|database|query> [options]
  benchos-cli plasmidsaurus <list|info|download> [options]
  benchos-cli quartzy <health|user|labs|inventory|order-requests|types> [options]
  benchos-cli codon-optimize [options]
  benchos-cli twist-order <vectors|gene|gene-block> [options]
  benchos-cli zebra <render|print> [options]

Environment:
  BENCHOS_WORKSPACE_DIR          Workspace root (default: /workspace)
  LABBOOK_API_BASE_URL           LabBook API base URL
  BENCHOS_AGENT_LABBOOK_API_BASE_URL
  LABBOOK_AGENT_TOKEN            Bearer token for API calls
  BENCHOS_AGENT_TOKEN
  BENCHOS_AGENT_USER_ID
  BENCHOS_AGENT_USER_EMAIL
  BENCHOS_AGENT_USER_NAME
`
	fmt.Fprint(os.Stderr, usage)
}

type repeatedFlagValues []string

func (f *repeatedFlagValues) String() string {
	return strings.Join(*f, ",")
}

func (f *repeatedFlagValues) Set(value string) error {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return errors.New("empty --form value")
	}
	*f = append(*f, trimmed)
	return nil
}

func runWhoAmI() error {
	payload := map[string]string{
		"userId":     firstNonEmpty(os.Getenv("BENCHOS_AGENT_USER_ID"), os.Getenv("LABBOOK_AGENT_USER_ID")),
		"userEmail":  firstNonEmpty(os.Getenv("BENCHOS_AGENT_USER_EMAIL"), os.Getenv("LABBOOK_AGENT_USER_EMAIL")),
		"userName":   firstNonEmpty(os.Getenv("BENCHOS_AGENT_USER_NAME"), os.Getenv("LABBOOK_AGENT_USER_NAME")),
		"workspace":  workspaceRoot(),
		"apiBaseUrl": apiBaseURL(),
	}
	return writeJSON(payload)
}

func runHealth() error {
	resp, body, err := apiRequest(http.MethodGet, "/api/health", "")
	if err != nil {
		return err
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("health check failed: status=%d body=%s", resp.StatusCode, strings.TrimSpace(body))
	}
	fmt.Println(strings.TrimSpace(body))
	return nil
}

func runWorkspace(args []string) error {
	if len(args) == 0 {
		return errors.New("workspace subcommand is required")
	}
	sub := args[0]
	subArgs := args[1:]

	switch sub {
	case "ls":
		pathArg := "."
		if len(subArgs) > 0 {
			pathArg = subArgs[0]
		}
		return workspaceList(pathArg)
	case "read":
		if len(subArgs) < 1 {
			return errors.New("usage: workspace read <path>")
		}
		return workspaceRead(subArgs[0])
	case "write":
		return workspaceWriteOrAppend(false, subArgs)
	case "append":
		return workspaceWriteOrAppend(true, subArgs)
	case "mkdir":
		if len(subArgs) < 1 {
			return errors.New("usage: workspace mkdir <path>")
		}
		return workspaceMkdir(subArgs[0])
	default:
		return fmt.Errorf("unknown workspace subcommand: %s", sub)
	}
}

func workspaceList(relativePath string) error {
	target, err := resolveWorkspacePath(relativePath, true)
	if err != nil {
		return err
	}
	info, err := os.Stat(target)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("path is not a directory: %s", relativePath)
	}

	dirEntries, err := os.ReadDir(target)
	if err != nil {
		return err
	}

	entries := make([]listEntry, 0, len(dirEntries))
	for _, item := range dirEntries {
		itemPath := filepath.Join(target, item.Name())
		stat, err := os.Stat(itemPath)
		if err != nil {
			continue
		}
		rel, _ := filepath.Rel(workspaceRoot(), itemPath)
		entryType := "file"
		size := stat.Size()
		if stat.IsDir() {
			entryType = "directory"
			size = 0
		}
		entries = append(entries, listEntry{
			Name:       item.Name(),
			Path:       filepath.ToSlash(rel),
			Type:       entryType,
			SizeBytes:  size,
			ModifiedAt: stat.ModTime().UTC().Format(time.RFC3339),
		})
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Type != entries[j].Type {
			return entries[i].Type == "directory"
		}
		return entries[i].Name < entries[j].Name
	})

	relCurrent, _ := filepath.Rel(workspaceRoot(), target)
	if relCurrent == "." {
		relCurrent = "."
	}
	output := map[string]any{
		"path":    filepath.ToSlash(relCurrent),
		"entries": entries,
	}
	return writeJSON(output)
}

func workspaceRead(relativePath string) error {
	target, err := resolveWorkspacePath(relativePath, false)
	if err != nil {
		return err
	}
	if isWorkspaceShadowSkillsPath(target) {
		return fmt.Errorf("shadow skill files under /workspace/skills are not authoritative; use canonical skills under %s", userSkillsRoot())
	}
	contents, err := os.ReadFile(target)
	if err != nil {
		return err
	}
	if looksLikeUnsafeBinary(contents, target) {
		name := filepath.Base(target)
		if strings.HasSuffix(strings.ToLower(target), ".pdf") {
			return fmt.Errorf("refusing to stream PDF %s as raw bytes; use the agent read tool for extracted text", name)
		}
		return fmt.Errorf("refusing to stream binary file %s as raw bytes", name)
	}
	_, err = os.Stdout.Write(contents)
	return err
}

func looksLikeUnsafeBinary(contents []byte, target string) bool {
	lower := strings.ToLower(target)
	switch {
	case strings.HasSuffix(lower, ".pdf"),
		strings.HasSuffix(lower, ".doc"),
		strings.HasSuffix(lower, ".docx"),
		strings.HasSuffix(lower, ".ppt"),
		strings.HasSuffix(lower, ".pptx"),
		strings.HasSuffix(lower, ".xls"),
		strings.HasSuffix(lower, ".xlsx"),
		strings.HasSuffix(lower, ".zip"),
		strings.HasSuffix(lower, ".gz"),
		strings.HasSuffix(lower, ".tar"):
		return true
	}

	sample := contents
	if len(sample) > 4096 {
		sample = sample[:4096]
	}
	var suspicious int
	for _, b := range sample {
		printable := b >= 32 && b <= 126
		allowedControl := b == 9 || b == 10 || b == 13
		if b == 0 {
			return true
		}
		if !printable && !allowedControl {
			suspicious++
		}
	}
	return len(sample) > 0 && float64(suspicious)/float64(len(sample)) > 0.2
}

func workspaceWriteOrAppend(appendMode bool, args []string) error {
	fs := flag.NewFlagSet("workspace", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	content := fs.String("content", "", "inline content")
	fromStdin := fs.Bool("stdin", false, "read content from stdin")
	if err := fs.Parse(args); err != nil {
		return err
	}
	remaining := fs.Args()
	if len(remaining) < 1 {
		if appendMode {
			return errors.New("usage: workspace append <path> [--content TEXT|--stdin]")
		}
		return errors.New("usage: workspace write <path> [--content TEXT|--stdin]")
	}

	relativePath := remaining[0]
	body, err := parseBodyInput(*content, *fromStdin)
	if err != nil {
		return err
	}

	target, err := resolveWorkspacePath(relativePath, false)
	if err != nil {
		return err
	}
	if isWorkspaceShadowSkillsPath(target) {
		return fmt.Errorf("writing to /workspace/skills is blocked; use canonical skills under %s", userSkillsRoot())
	}

	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}

	flags := os.O_CREATE | os.O_WRONLY
	if appendMode {
		flags |= os.O_APPEND
	} else {
		flags |= os.O_TRUNC
	}
	fh, err := os.OpenFile(target, flags, 0o644)
	if err != nil {
		return err
	}
	defer fh.Close()
	if _, err := fh.WriteString(body); err != nil {
		return err
	}

	rel, _ := filepath.Rel(workspaceRoot(), target)
	fmt.Println(filepath.ToSlash(rel))
	return nil
}

func workspaceMkdir(relativePath string) error {
	target, err := resolveWorkspacePath(relativePath, false)
	if err != nil {
		return err
	}
	if isWorkspaceShadowSkillsPath(target) {
		return fmt.Errorf("creating directories under /workspace/skills is blocked; use canonical skills under %s", userSkillsRoot())
	}
	if err := os.MkdirAll(target, 0o755); err != nil {
		return err
	}
	rel, _ := filepath.Rel(workspaceRoot(), target)
	fmt.Println(filepath.ToSlash(rel))
	return nil
}

func runMemory(args []string) error {
	if len(args) == 0 {
		return errors.New("memory subcommand is required")
	}
	sub := args[0]
	subArgs := args[1:]

	switch sub {
	case "ensure":
		files, err := ensureMemoryFiles(time.Now().UTC())
		if err != nil {
			return err
		}
		return writeJSON(files)
	case "remember":
		return memoryRemember(subArgs)
	case "note":
		return memoryNote(subArgs)
	case "show":
		return memoryShow(subArgs)
	default:
		return fmt.Errorf("unknown memory subcommand: %s", sub)
	}
}

type skillListEntry struct {
	Scope       string `json:"scope"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Path        string `json:"path"`
}

func runSkills(args []string) error {
	if len(args) == 0 {
		return errors.New("skills subcommand is required")
	}
	sub := strings.ToLower(strings.TrimSpace(args[0]))
	switch sub {
	case "list", "ls":
		return skillsList()
	case "create":
		return skillsCreate(args[1:])
	case "request-share":
		return skillsRequestShare(args[1:])
	default:
		return fmt.Errorf("unknown skills subcommand: %s", sub)
	}
}

func skillsList() error {
	entries := []skillListEntry{}
	localEntries, err := collectSkillsFromRoot(userSkillsRoot(), "user")
	if err != nil {
		return err
	}
	entries = append(entries, localEntries...)
	sharedEntries, err := collectSkillsFromRoot(sharedSkillsRoot(), "shared")
	if err != nil {
		return err
	}
	entries = append(entries, sharedEntries...)
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Scope != entries[j].Scope {
			return entries[i].Scope < entries[j].Scope
		}
		return entries[i].Path < entries[j].Path
	})
	return writeJSON(map[string]any{"skills": entries})
}

func skillsCreate(args []string) error {
	fs := flag.NewFlagSet("skills create", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	name := fs.String("name", "", "skill name")
	description := fs.String("description", "", "skill description")
	relativePath := fs.String("path", "", "relative path under user skills directory")
	content := fs.String("content", "", "full SKILL.md content")
	fromStdin := fs.Bool("stdin", false, "read SKILL.md content from stdin")
	if err := fs.Parse(args); err != nil {
		return err
	}

	skillName := strings.TrimSpace(*name)
	if skillName == "" {
		return errors.New("--name is required")
	}
	skillDescription := strings.TrimSpace(*description)
	if skillDescription == "" {
		skillDescription = "User-defined BenchOS skill."
	}

	defaultPath := slugifySkillName(skillName)
	if defaultPath == "" {
		defaultPath = "user-skill"
	}
	normalizedPath, err := normalizeSkillRelativePath(firstNonEmpty(strings.TrimSpace(*relativePath), defaultPath))
	if err != nil {
		return err
	}
	targetDir := filepath.Join(userSkillsRoot(), filepath.FromSlash(normalizedPath))
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return err
	}

	body, err := parseBodyInput(*content, *fromStdin)
	if err != nil {
		return err
	}
	if strings.TrimSpace(body) == "" {
		body = strings.Join([]string{
			"---",
			fmt.Sprintf("name: %s", skillName),
			fmt.Sprintf("description: %s", skillDescription),
			"---",
			"",
			fmt.Sprintf("# %s", skillName),
			"",
			skillDescription,
			"",
			"## Usage",
			"- Add concrete instructions for this skill.",
			"- Keep examples short and executable.",
			"",
		}, "\n")
	}
	skillFilePath := filepath.Join(targetDir, "SKILL.md")
	if err := os.WriteFile(skillFilePath, []byte(ensureTrailingNewline(body)), 0o644); err != nil {
		return err
	}
	return writeJSON(map[string]any{
		"scope":       "user",
		"name":        skillName,
		"description": skillDescription,
		"path":        normalizedPath,
		"file":        skillFilePath,
	})
}

func skillsRequestShare(args []string) error {
	fs := flag.NewFlagSet("skills request-share", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	name := fs.String("name", "", "skill name")
	relativePath := fs.String("path", "", "relative path under user skills directory")
	note := fs.String("note", "", "reason for share request")
	if err := fs.Parse(args); err != nil {
		return err
	}
	skillName := strings.TrimSpace(*name)
	if skillName == "" {
		return errors.New("--name is required")
	}
	normalizedPath := ""
	if strings.TrimSpace(*relativePath) != "" {
		var err error
		normalizedPath, err = normalizeSkillRelativePath(*relativePath)
		if err != nil {
			return err
		}
	}
	payload := map[string]any{
		"name": skillName,
	}
	if normalizedPath != "" {
		payload["relativePath"] = normalizedPath
	}
	if strings.TrimSpace(*note) != "" {
		payload["note"] = strings.TrimSpace(*note)
	}
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	resp, responseBody, err := apiRequest(http.MethodPost, "/api/agent/skills/share-request", string(bodyBytes))
	if err != nil {
		return err
	}
	fmt.Print(responseBody)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("request failed: status=%d", resp.StatusCode)
	}
	return nil
}

func memoryRemember(args []string) error {
	fs := flag.NewFlagSet("memory remember", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fact := fs.String("fact", "", "durable fact text")
	section := fs.String("section", "Durable facts", "section title")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*fact) == "" {
		return errors.New("--fact is required")
	}

	now := time.Now().UTC()
	files, err := ensureMemoryFiles(now)
	if err != nil {
		return err
	}

	longtermPath := files["longterm"]
	timestamp := now.Format("2006-01-02 15:04 UTC")
	entry := fmt.Sprintf("\n## %s\n- %s: %s\n", strings.TrimSpace(*section), timestamp, strings.TrimSpace(*fact))
	if err := appendText(longtermPath, entry); err != nil {
		return err
	}

	dailyPath := files["today"]
	dailyEntry := fmt.Sprintf("\n- %s: Learned durable fact -> %s\n", timestamp, strings.TrimSpace(*fact))
	if err := appendText(dailyPath, dailyEntry); err != nil {
		return err
	}

	fmt.Println("remembered")
	return nil
}

func memoryNote(args []string) error {
	fs := flag.NewFlagSet("memory note", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	note := fs.String("note", "", "daily note text")
	date := fs.String("date", "", "date in YYYY-MM-DD (optional)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*note) == "" {
		return errors.New("--note is required")
	}

	now := time.Now().UTC()
	files, err := ensureMemoryFiles(now)
	if err != nil {
		return err
	}

	targetPath := files["today"]
	if strings.TrimSpace(*date) != "" {
		if _, err := time.Parse("2006-01-02", strings.TrimSpace(*date)); err != nil {
			return fmt.Errorf("invalid date %q: %w", *date, err)
		}
		targetPath = filepath.Join(memoryRoot(), strings.TrimSpace(*date)+".md")
		if _, err := ensureFile(targetPath, fmt.Sprintf("# %s\n\n", strings.TrimSpace(*date))); err != nil {
			return err
		}
	}

	timestamp := now.Format("2006-01-02 15:04 UTC")
	entry := fmt.Sprintf("\n- %s: %s\n", timestamp, strings.TrimSpace(*note))
	if err := appendText(targetPath, entry); err != nil {
		return err
	}
	fmt.Println("noted")
	return nil
}

func memoryShow(args []string) error {
	fs := flag.NewFlagSet("memory show", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	date := fs.String("date", "", "date in YYYY-MM-DD")
	longterm := fs.Bool("longterm", false, "show long-term memory")
	if err := fs.Parse(args); err != nil {
		return err
	}

	now := time.Now().UTC()
	files, err := ensureMemoryFiles(now)
	if err != nil {
		return err
	}

	targetPath := files["today"]
	if *longterm {
		targetPath = files["longterm"]
	} else if strings.TrimSpace(*date) != "" {
		if _, err := time.Parse("2006-01-02", strings.TrimSpace(*date)); err != nil {
			return fmt.Errorf("invalid date %q: %w", *date, err)
		}
		targetPath = filepath.Join(memoryRoot(), strings.TrimSpace(*date)+".md")
	}

	content, err := os.ReadFile(targetPath)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(content)
	return err
}

func runAPI(args []string) error {
	fs := flag.NewFlagSet("api", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	method := fs.String("method", "GET", "HTTP method")
	pathArg := fs.String("path", "", "API path")
	body := fs.String("body", "", "JSON request body")
	stdinBody := fs.Bool("stdin-body", false, "read request body from stdin")
	rawOutput := fs.Bool("raw", false, "print full response body without compact formatting")
	filePath := fs.String("file", "", "workspace-relative file path to upload as multipart/form-data")
	fileField := fs.String("file-field", "file", "multipart file field name")
	var formValues repeatedFlagValues
	fs.Var(&formValues, "form", "multipart form key=value (repeatable)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*pathArg) == "" {
		return errors.New("--path is required")
	}
	cleanMethod := strings.ToUpper(strings.TrimSpace(*method))
	uploadPath := strings.TrimSpace(*filePath)
	if uploadPath != "" {
		if *stdinBody || strings.TrimSpace(*body) != "" {
			return errors.New("--file cannot be combined with --body or --stdin-body")
		}
		uploadFieldName := strings.TrimSpace(*fileField)
		if uploadFieldName == "" {
			return errors.New("--file-field is required when --file is provided")
		}
		resolvedUploadPath, err := resolveWorkspacePath(uploadPath, false)
		if err != nil {
			return err
		}
		uploadBytes, err := os.ReadFile(resolvedUploadPath)
		if err != nil {
			return err
		}
		formData, err := parseFormFields(formValues)
		if err != nil {
			return err
		}
		resp, responseBody, err := apiMultipartRequest(cleanMethod, *pathArg, uploadFieldName, filepath.Base(resolvedUploadPath), uploadBytes, formData)
		if err != nil {
			return err
		}
		fmt.Print(formatAPIResponse(*pathArg, responseBody, *rawOutput))
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	}

	requestBody, err := parseBodyInput(*body, *stdinBody)
	if err != nil {
		return err
	}

	resp, responseBody, err := apiRequest(cleanMethod, *pathArg, requestBody)
	if err != nil {
		return err
	}
	fmt.Print(formatAPIResponse(*pathArg, responseBody, *rawOutput))
	if resp.StatusCode >= 400 {
		return fmt.Errorf("request failed: status=%d", resp.StatusCode)
	}
	return nil
}

func runSearch(args []string) error {
	if len(args) == 0 {
		return errors.New("search subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "entries", "entry":
		return searchEntries(args[1:])
	case "registry":
		return searchRegistry(args[1:])
	default:
		return fmt.Errorf("unknown search subcommand: %s", args[0])
	}
}

func searchEntries(args []string) error {
	fs := flag.NewFlagSet("search entries", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	query := fs.String("query", "", "free-text query")
	queryShort := fs.String("q", "", "free-text query")
	project := fs.String("project", "", "project filter")
	tag := fs.String("tag", "", "tag filter")
	from := fs.String("from", "", "updated date lower bound (YYYY-MM-DD)")
	to := fs.String("to", "", "updated date upper bound (YYYY-MM-DD)")
	rawOutput := fs.Bool("raw", false, "print full response body without compact formatting")
	if err := fs.Parse(args); err != nil {
		return err
	}

	params := url.Values{}
	if value := firstNonEmpty(strings.TrimSpace(*query), strings.TrimSpace(*queryShort)); value != "" {
		params.Set("q", value)
	}
	if value := strings.TrimSpace(*project); value != "" {
		params.Set("project", value)
	}
	if value := strings.TrimSpace(*tag); value != "" {
		params.Set("tag", value)
	}
	if value := strings.TrimSpace(*from); value != "" {
		params.Set("from", value)
	}
	if value := strings.TrimSpace(*to); value != "" {
		params.Set("to", value)
	}

	return runSearchRequest(buildPathWithQuery("/api/entries", params), "entries", *rawOutput)
}

func searchRegistry(args []string) error {
	fs := flag.NewFlagSet("search registry", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	query := fs.String("query", "", "free-text query")
	queryShort := fs.String("q", "", "free-text query")
	kind := fs.String("kind", "", "registry kind filter")
	limit := fs.Int("limit", 25, "maximum number of results")
	offset := fs.Int("offset", 0, "result offset")
	ownerOnly := fs.Bool("owner-only", false, "only include items created by the current user")
	hasAttachments := fs.Bool("has-attachments", false, "only include items with attachments")
	includeEntryLinks := fs.Bool("include-entry-links", false, "include linked entries in the raw response")
	rawOutput := fs.Bool("raw", false, "print full response body without compact formatting")
	if err := fs.Parse(args); err != nil {
		return err
	}

	params := url.Values{}
	if value := firstNonEmpty(strings.TrimSpace(*query), strings.TrimSpace(*queryShort)); value != "" {
		params.Set("q", value)
	}
	if value := strings.TrimSpace(*kind); value != "" {
		params.Set("kind", value)
	}
	if *limit > 0 {
		params.Set("limit", fmt.Sprintf("%d", *limit))
	}
	if *offset > 0 {
		params.Set("offset", fmt.Sprintf("%d", *offset))
	}
	if *ownerOnly {
		params.Set("ownerOnly", "1")
	}
	if *hasAttachments {
		params.Set("hasAttachments", "1")
	}
	if *includeEntryLinks {
		params.Set("includeEntryLinks", "1")
	}

	return runSearchRequest(buildPathWithQuery("/api/registry", params), "registry", *rawOutput)
}

func runSearchRequest(reqPath string, scope string, raw bool) error {
	resp, responseBody, err := apiRequest(http.MethodGet, reqPath, "")
	if err != nil {
		return err
	}
	fmt.Print(formatSearchResponse(scope, responseBody, raw))
	if resp.StatusCode >= 400 {
		return fmt.Errorf("request failed: status=%d", resp.StatusCode)
	}
	return nil
}

func runCapabilities(args []string) error {
	if len(args) == 0 {
		return errors.New("capabilities subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "list", "ls":
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/agent/capabilities", "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "install":
		fs := flag.NewFlagSet("capabilities install", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		name := fs.String("name", "", "capability pack name")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if strings.TrimSpace(*name) == "" {
			return errors.New("--name is required")
		}
		payload := fmt.Sprintf(`{"capabilityName":%q}`, strings.TrimSpace(*name))
		resp, responseBody, err := apiRequest(http.MethodPost, "/api/agent/capabilities/install", payload)
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown capabilities subcommand: %s", args[0])
	}
}

func runExec(args []string) error {
	fs := flag.NewFlagSet("exec", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	capability := fs.String("capability", "", "installed capability pack name")
	workingDir := fs.String("cwd", ".", "workspace-relative working directory")
	timeoutMs := fs.Int("timeout-ms", 60000, "execution timeout in milliseconds")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*capability) == "" {
		return errors.New("--capability is required")
	}
	commandArgs := fs.Args()
	if len(commandArgs) == 0 {
		return errors.New("exec requires command arguments after --")
	}
	payload, err := json.Marshal(map[string]any{
		"capabilityName":   strings.TrimSpace(*capability),
		"argv":             commandArgs,
		"workingDirectory": strings.TrimSpace(*workingDir),
		"timeoutMs":        *timeoutMs,
	})
	if err != nil {
		return err
	}
	resp, responseBody, err := apiRequest(http.MethodPost, "/api/agent/exec/jobs", string(payload))
	if err != nil {
		return err
	}
	fmt.Print(responseBody)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("request failed: status=%d", resp.StatusCode)
	}
	return nil
}

func runWeb(args []string) error {
	if len(args) == 0 {
		return errors.New("web subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "allowlist", "list", "ls":
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/agent/web/allowlist", "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "fetch":
		fs := flag.NewFlagSet("web fetch", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		urlArg := fs.String("url", "", "allowlisted URL to fetch")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if strings.TrimSpace(*urlArg) == "" {
			return errors.New("--url is required")
		}
		payload := fmt.Sprintf(`{"url":%q}`, strings.TrimSpace(*urlArg))
		resp, responseBody, err := apiRequest(http.MethodPost, "/api/agent/web/fetch", payload)
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown web subcommand: %s", args[0])
	}
}

func runSnapgene(args []string) error {
	if len(args) == 0 {
		return errors.New("snapgene subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "parse-workspace":
		fs := flag.NewFlagSet("snapgene parse-workspace", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		pathArg := fs.String("path", "", "workspace-relative .dna path")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if strings.TrimSpace(*pathArg) == "" {
			return errors.New("--path is required")
		}
		payload, err := json.Marshal(map[string]any{"path": strings.TrimSpace(*pathArg)})
		if err != nil {
			return err
		}
		resp, responseBody, err := apiRequest(http.MethodPost, "/api/integrations/snapgene/parse-workspace", string(payload))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "seqviz":
		fs := flag.NewFlagSet("snapgene seqviz", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		registryID := fs.Int("registry-id", 0, "Registry item ID")
		attachmentID := fs.Int("attachment-id", 0, "Registry attachment ID")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *registryID <= 0 || *attachmentID <= 0 {
			return errors.New("--registry-id and --attachment-id are required")
		}
		reqPath := fmt.Sprintf("/api/registry/%d/attachments/%d/seqviz", *registryID, *attachmentID)
		resp, responseBody, err := apiRequest(http.MethodGet, reqPath, "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "compute-proteins":
		fs := flag.NewFlagSet("snapgene compute-proteins", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		registryID := fs.Int("registry-id", 0, "Registry item ID")
		attachmentID := fs.Int("attachment-id", 0, "Registry attachment ID")
		overwrite := fs.Bool("overwrite", true, "overwrite existing encoded proteins")
		includeBackbone := fs.Bool("include-backbone", true, "include backbone proteins")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *registryID <= 0 {
			return errors.New("--registry-id is required")
		}
		payloadMap := map[string]any{
			"overwrite":       *overwrite,
			"includeBackbone": *includeBackbone,
		}
		if *attachmentID > 0 {
			payloadMap["attachmentId"] = *attachmentID
		}
		payload, err := json.Marshal(payloadMap)
		if err != nil {
			return err
		}
		reqPath := fmt.Sprintf("/api/registry/%d/compute-proteins", *registryID)
		resp, responseBody, err := apiRequest(http.MethodPost, reqPath, string(payload))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown snapgene subcommand: %s", args[0])
	}
}

func runNotion(args []string) error {
	if len(args) == 0 {
		return errors.New("notion subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "search":
		fs := flag.NewFlagSet("notion search", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		query := fs.String("query", "", "search query")
		queryShort := fs.String("q", "", "search query")
		typeArg := fs.String("type", "", "page or database")
		limit := fs.Int("limit", 20, "maximum number of results")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		value := firstNonEmpty(*query, *queryShort)
		if value == "" {
			if remaining := fs.Args(); len(remaining) > 0 {
				value = strings.Join(remaining, " ")
			}
		}
		if value == "" {
			return errors.New("query is required")
		}
		payloadMap := map[string]any{
			"query": value,
			"limit": *limit,
		}
		if strings.TrimSpace(*typeArg) != "" {
			payloadMap["type"] = strings.TrimSpace(*typeArg)
		}
		payload, err := json.Marshal(payloadMap)
		if err != nil {
			return err
		}
		resp, responseBody, err := apiRequest(http.MethodPost, "/api/integrations/notion/search", string(payload))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "page":
		fs := flag.NewFlagSet("notion page", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		id := fs.String("id", "", "page ID")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		pageID := firstNonEmpty(*id)
		if pageID == "" && len(fs.Args()) > 0 {
			pageID = strings.TrimSpace(fs.Args()[0])
		}
		if pageID == "" {
			return errors.New("page ID is required")
		}
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/notion/page/"+url.PathEscape(pageID), "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "read":
		fs := flag.NewFlagSet("notion read", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		id := fs.String("id", "", "page ID")
		depth := fs.Int("depth", 3, "child block traversal depth")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		pageID := firstNonEmpty(*id)
		if pageID == "" && len(fs.Args()) > 0 {
			pageID = strings.TrimSpace(fs.Args()[0])
		}
		if pageID == "" {
			return errors.New("page ID is required")
		}
		reqPath := buildPathWithQuery("/api/integrations/notion/read/"+url.PathEscape(pageID), url.Values{
			"depth": []string{fmt.Sprintf("%d", *depth)},
		})
		resp, responseBody, err := apiRequest(http.MethodGet, reqPath, "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "databases":
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/notion/databases", "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "database":
		fs := flag.NewFlagSet("notion database", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		id := fs.String("id", "", "database ID")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		databaseID := firstNonEmpty(*id)
		if databaseID == "" && len(fs.Args()) > 0 {
			databaseID = strings.TrimSpace(fs.Args()[0])
		}
		if databaseID == "" {
			return errors.New("database ID is required")
		}
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/notion/databases/"+url.PathEscape(databaseID), "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "query":
		fs := flag.NewFlagSet("notion query", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		id := fs.String("id", "", "database ID")
		limit := fs.Int("limit", 20, "maximum number of results")
		filter := fs.String("filter", "", "JSON filter payload")
		sorts := fs.String("sorts", "", "JSON sorts payload")
		startCursor := fs.String("start-cursor", "", "pagination cursor")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		databaseID := firstNonEmpty(*id)
		if databaseID == "" && len(fs.Args()) > 0 {
			databaseID = strings.TrimSpace(fs.Args()[0])
		}
		if databaseID == "" {
			return errors.New("database ID is required")
		}
		payload := map[string]any{"limit": *limit}
		if strings.TrimSpace(*startCursor) != "" {
			payload["startCursor"] = strings.TrimSpace(*startCursor)
		}
		if strings.TrimSpace(*filter) != "" {
			var filterValue any
			if err := json.Unmarshal([]byte(*filter), &filterValue); err != nil {
				return fmt.Errorf("invalid --filter JSON: %w", err)
			}
			payload["filter"] = filterValue
		}
		if strings.TrimSpace(*sorts) != "" {
			var sortsValue any
			if err := json.Unmarshal([]byte(*sorts), &sortsValue); err != nil {
				return fmt.Errorf("invalid --sorts JSON: %w", err)
			}
			payload["sorts"] = sortsValue
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		reqPath := "/api/integrations/notion/databases/" + url.PathEscape(databaseID) + "/query"
		resp, responseBody, err := apiRequest(http.MethodPost, reqPath, string(body))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown notion subcommand: %s", args[0])
	}
}

func runPlasmidsaurus(args []string) error {
	if len(args) == 0 {
		return errors.New("plasmidsaurus subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "list":
		fs := flag.NewFlagSet("plasmidsaurus list", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		status := fs.String("status", "", "status filter")
		noShared := fs.Bool("no-shared", false, "exclude shared items")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		params := url.Values{}
		params.Set("shared", fmt.Sprintf("%t", !*noShared))
		if strings.TrimSpace(*status) != "" {
			params.Set("status", strings.TrimSpace(*status))
		}
		resp, responseBody, err := apiRequest(http.MethodGet, buildPathWithQuery("/api/integrations/plasmidsaurus/items", params), "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "info":
		fs := flag.NewFlagSet("plasmidsaurus info", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		code := fs.String("item-code", "", "Plasmidsaurus item code")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		itemCode := firstNonEmpty(*code)
		if itemCode == "" && len(fs.Args()) > 0 {
			itemCode = strings.TrimSpace(fs.Args()[0])
		}
		if itemCode == "" {
			return errors.New("item code is required")
		}
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/plasmidsaurus/items/"+url.PathEscape(itemCode), "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "download":
		fs := flag.NewFlagSet("plasmidsaurus download", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		code := fs.String("item-code", "", "Plasmidsaurus item code")
		outputDir := fs.String("output", "downloads/plasmidsaurus", "workspace-relative output directory")
		includeResults := fs.Bool("results", true, "download results zip")
		includeReads := fs.Bool("reads", true, "download reads zip")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		itemCode := firstNonEmpty(*code)
		if itemCode == "" && len(fs.Args()) > 0 {
			itemCode = strings.TrimSpace(fs.Args()[0])
		}
		if itemCode == "" {
			return errors.New("item code is required")
		}
		body, err := json.Marshal(map[string]any{
			"relativeOutputDir": strings.TrimSpace(*outputDir),
			"includeResults":    *includeResults,
			"includeReads":      *includeReads,
		})
		if err != nil {
			return err
		}
		reqPath := "/api/integrations/plasmidsaurus/items/" + url.PathEscape(itemCode) + "/download"
		resp, responseBody, err := apiRequest(http.MethodPost, reqPath, string(body))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown plasmidsaurus subcommand: %s", args[0])
	}
}

func runQuartzy(args []string) error {
	if len(args) == 0 {
		return errors.New("quartzy subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "health":
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/quartzy/health", "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "user":
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/quartzy/user", "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "labs":
		if len(args) < 2 {
			return errors.New("quartzy labs subcommand is required")
		}
		switch strings.ToLower(strings.TrimSpace(args[1])) {
		case "list":
			fs := flag.NewFlagSet("quartzy labs list", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			orgID := fs.String("organization-id", "", "organization ID")
			page := fs.Int("page", 0, "page number")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			params := url.Values{}
			if strings.TrimSpace(*orgID) != "" {
				params.Set("organizationId", strings.TrimSpace(*orgID))
			}
			if *page > 0 {
				params.Set("page", fmt.Sprintf("%d", *page))
			}
			resp, responseBody, err := apiRequest(http.MethodGet, buildPathWithQuery("/api/integrations/quartzy/labs", params), "")
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		case "get":
			fs := flag.NewFlagSet("quartzy labs get", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			id := fs.String("id", "", "lab ID")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			labID := firstNonEmpty(*id)
			if labID == "" && len(fs.Args()) > 0 {
				labID = strings.TrimSpace(fs.Args()[0])
			}
			if labID == "" {
				return errors.New("lab ID is required")
			}
			resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/quartzy/labs/"+url.PathEscape(labID), "")
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		default:
			return fmt.Errorf("unknown quartzy labs subcommand: %s", args[1])
		}
	case "inventory":
		if len(args) < 2 {
			return errors.New("quartzy inventory subcommand is required")
		}
		switch strings.ToLower(strings.TrimSpace(args[1])) {
		case "list":
			fs := flag.NewFlagSet("quartzy inventory list", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			labID := fs.String("lab-id", "", "lab ID")
			page := fs.Int("page", 0, "page number")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			params := url.Values{}
			if strings.TrimSpace(*labID) != "" {
				params.Set("labId", strings.TrimSpace(*labID))
			}
			if *page > 0 {
				params.Set("page", fmt.Sprintf("%d", *page))
			}
			resp, responseBody, err := apiRequest(http.MethodGet, buildPathWithQuery("/api/integrations/quartzy/inventory", params), "")
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		case "get":
			fs := flag.NewFlagSet("quartzy inventory get", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			id := fs.String("id", "", "inventory item ID")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			itemID := firstNonEmpty(*id)
			if itemID == "" && len(fs.Args()) > 0 {
				itemID = strings.TrimSpace(fs.Args()[0])
			}
			if itemID == "" {
				return errors.New("inventory item ID is required")
			}
			resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/quartzy/inventory/"+url.PathEscape(itemID), "")
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		case "update":
			fs := flag.NewFlagSet("quartzy inventory update", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			id := fs.String("id", "", "inventory item ID")
			quantity := fs.String("quantity", "", "quantity")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			itemID := strings.TrimSpace(*id)
			if itemID == "" {
				return errors.New("--id is required")
			}
			if strings.TrimSpace(*quantity) == "" {
				return errors.New("--quantity is required")
			}
			body, err := json.Marshal(map[string]any{"quantity": strings.TrimSpace(*quantity)})
			if err != nil {
				return err
			}
			resp, responseBody, err := apiRequest(http.MethodPut, "/api/integrations/quartzy/inventory/"+url.PathEscape(itemID), string(body))
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		default:
			return fmt.Errorf("unknown quartzy inventory subcommand: %s", args[1])
		}
	case "order-requests":
		if len(args) < 2 {
			return errors.New("quartzy order-requests subcommand is required")
		}
		switch strings.ToLower(strings.TrimSpace(args[1])) {
		case "list":
			fs := flag.NewFlagSet("quartzy order-requests list", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			labID := fs.String("lab-id", "", "lab ID")
			page := fs.Int("page", 0, "page number")
			status := fs.String("status", "", "comma-separated status filters")
			created := fs.Bool("created", false, "shortcut for pending requests")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			params := url.Values{}
			if strings.TrimSpace(*labID) != "" {
				params.Set("labId", strings.TrimSpace(*labID))
			}
			if *page > 0 {
				params.Set("page", fmt.Sprintf("%d", *page))
			}
			if *created {
				params.Set("created", "true")
			}
			if strings.TrimSpace(*status) != "" {
				params.Set("status", strings.TrimSpace(*status))
			}
			resp, responseBody, err := apiRequest(http.MethodGet, buildPathWithQuery("/api/integrations/quartzy/order-requests", params), "")
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		case "get":
			fs := flag.NewFlagSet("quartzy order-requests get", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			id := fs.String("id", "", "order request ID")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			requestID := firstNonEmpty(*id)
			if requestID == "" && len(fs.Args()) > 0 {
				requestID = strings.TrimSpace(fs.Args()[0])
			}
			if requestID == "" {
				return errors.New("order request ID is required")
			}
			resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/quartzy/order-requests/"+url.PathEscape(requestID), "")
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		case "create":
			fs := flag.NewFlagSet("quartzy order-requests create", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			labID := fs.String("lab-id", "", "lab ID")
			typeID := fs.String("type-id", "", "type ID")
			name := fs.String("name", "", "item name")
			vendorName := fs.String("vendor-name", "", "vendor name")
			catalogNumber := fs.String("catalog-number", "", "catalog number")
			priceAmount := fs.String("price-amount", "", "price amount")
			priceCurrency := fs.String("price-currency", "", "price currency")
			quantity := fs.Int("quantity", 0, "quantity")
			vendorProductID := fs.String("vendor-product-id", "", "vendor product ID")
			requiredBefore := fs.String("required-before", "", "required before date")
			notes := fs.String("notes", "", "notes")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			if strings.TrimSpace(*typeID) == "" || strings.TrimSpace(*name) == "" || strings.TrimSpace(*vendorName) == "" ||
				strings.TrimSpace(*catalogNumber) == "" || strings.TrimSpace(*priceAmount) == "" ||
				strings.TrimSpace(*priceCurrency) == "" || *quantity <= 0 {
				return errors.New("--type-id, --name, --vendor-name, --catalog-number, --price-amount, --price-currency, and --quantity are required")
			}
			payloadMap := map[string]any{
				"typeId":        strings.TrimSpace(*typeID),
				"name":          strings.TrimSpace(*name),
				"vendorName":    strings.TrimSpace(*vendorName),
				"catalogNumber": strings.TrimSpace(*catalogNumber),
				"priceAmount":   strings.TrimSpace(*priceAmount),
				"priceCurrency": strings.TrimSpace(*priceCurrency),
				"quantity":      *quantity,
			}
			if strings.TrimSpace(*labID) != "" {
				payloadMap["labId"] = strings.TrimSpace(*labID)
			}
			if strings.TrimSpace(*vendorProductID) != "" {
				payloadMap["vendorProductId"] = strings.TrimSpace(*vendorProductID)
			}
			if strings.TrimSpace(*requiredBefore) != "" {
				payloadMap["requiredBefore"] = strings.TrimSpace(*requiredBefore)
			}
			if strings.TrimSpace(*notes) != "" {
				payloadMap["notes"] = strings.TrimSpace(*notes)
			}
			body, err := json.Marshal(payloadMap)
			if err != nil {
				return err
			}
			resp, responseBody, err := apiRequest(http.MethodPost, "/api/integrations/quartzy/order-requests", string(body))
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		case "update":
			fs := flag.NewFlagSet("quartzy order-requests update", flag.ContinueOnError)
			fs.SetOutput(io.Discard)
			id := fs.String("id", "", "order request ID")
			status := fs.String("status", "", "new status")
			if err := fs.Parse(args[2:]); err != nil {
				return err
			}
			if strings.TrimSpace(*id) == "" || strings.TrimSpace(*status) == "" {
				return errors.New("--id and --status are required")
			}
			body, err := json.Marshal(map[string]any{"status": strings.TrimSpace(*status)})
			if err != nil {
				return err
			}
			resp, responseBody, err := apiRequest(http.MethodPut, "/api/integrations/quartzy/order-requests/"+url.PathEscape(strings.TrimSpace(*id)), string(body))
			if err != nil {
				return err
			}
			fmt.Print(responseBody)
			if resp.StatusCode >= 400 {
				return fmt.Errorf("request failed: status=%d", resp.StatusCode)
			}
			return nil
		default:
			return fmt.Errorf("unknown quartzy order-requests subcommand: %s", args[1])
		}
	case "types":
		if len(args) < 2 || strings.ToLower(strings.TrimSpace(args[1])) != "list" {
			return errors.New("usage: quartzy types list [--lab-id <id>] [--name <name>] [--page <n>]")
		}
		fs := flag.NewFlagSet("quartzy types list", flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		labID := fs.String("lab-id", "", "lab ID")
		name := fs.String("name", "", "type name")
		page := fs.Int("page", 0, "page number")
		if err := fs.Parse(args[2:]); err != nil {
			return err
		}
		params := url.Values{}
		if strings.TrimSpace(*labID) != "" {
			params.Set("labId", strings.TrimSpace(*labID))
		}
		if strings.TrimSpace(*name) != "" {
			params.Set("name", strings.TrimSpace(*name))
		}
		if *page > 0 {
			params.Set("page", fmt.Sprintf("%d", *page))
		}
		resp, responseBody, err := apiRequest(http.MethodGet, buildPathWithQuery("/api/integrations/quartzy/types", params), "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown quartzy subcommand: %s", args[0])
	}
}

func runCodonOptimize(args []string) error {
	fs := flag.NewFlagSet("codon-optimize", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	sequence := fs.String("sequence", "", "protein or DNA sequence")
	accession := fs.String("accession", "", "NCBI protein accession")
	residues := fs.String("residues", "", "residue range like 1-300")
	name := fs.String("name", "", "construct name")
	organism := fs.String("organism", "", "target organism")
	vector := fs.String("vector", "", "target vector")
	if err := fs.Parse(args); err != nil {
		return err
	}
	payload := map[string]any{}
	if strings.TrimSpace(*sequence) != "" {
		payload["sequence"] = strings.TrimSpace(*sequence)
	}
	if strings.TrimSpace(*accession) != "" {
		payload["accession"] = strings.TrimSpace(*accession)
	}
	if strings.TrimSpace(*residues) != "" {
		payload["residues"] = strings.TrimSpace(*residues)
	}
	if strings.TrimSpace(*name) != "" {
		payload["name"] = strings.TrimSpace(*name)
	}
	if strings.TrimSpace(*organism) != "" {
		payload["organism"] = strings.TrimSpace(*organism)
	}
	if strings.TrimSpace(*vector) != "" {
		payload["vector"] = strings.TrimSpace(*vector)
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	resp, responseBody, err := apiRequest(http.MethodPost, "/api/integrations/codon-optimize", string(body))
	if err != nil {
		return err
	}
	fmt.Print(responseBody)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("request failed: status=%d", resp.StatusCode)
	}
	return nil
}

func runTwistOrder(args []string) error {
	if len(args) == 0 {
		return errors.New("twist-order subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "vectors":
		if len(args) < 2 || strings.ToLower(strings.TrimSpace(args[1])) != "list" {
			return errors.New("usage: twist-order vectors list")
		}
		resp, responseBody, err := apiRequest(http.MethodGet, "/api/integrations/twist/vectors", "")
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	case "gene", "gene-block":
		fs := flag.NewFlagSet("twist-order "+args[0], flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		sequence := fs.String("sequence", "", "DNA sequence")
		name := fs.String("name", "", "construct name")
		vectorID := fs.String("vector-id", "", "vector id")
		insertionPointID := fs.String("insertion-point-id", "", "insertion point id")
		recipientAddressID := fs.String("recipient-address-id", "", "recipient address id")
		firstName := fs.String("first-name", "", "first name")
		lastName := fs.String("last-name", "", "last name")
		phone := fs.String("phone", "", "phone")
		paymentMethodID := fs.String("payment-method-id", "", "payment method id")
		noPO := fs.Bool("no-po", false, "order without PO")
		quoteOnly := fs.Bool("quote-only", false, "quote only")
		confirm := fs.Bool("confirm", false, "confirm actual order creation")
		projectName := fs.String("project-name", "", "project name")
		externalID := fs.String("external-id", "", "external id")
		adaptersOn := fs.Bool("adapters-on", false, "enable adapters")
		dnaScale := fs.String("dna-scale", "", "DNA scale")
		deliveryFormat := fs.String("delivery-format", "", "delivery format")
		bufferCode := fs.String("buffer-code", "", "buffer code")
		normalization := fs.Float64("normalization", 0, "normalization value")
		glycerolStock := fs.Bool("glycerol-stock", false, "add glycerol stock")
		poReference := fs.String("po-reference", "", "PO reference")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if strings.TrimSpace(*sequence) == "" || strings.TrimSpace(*name) == "" || strings.TrimSpace(*recipientAddressID) == "" ||
			strings.TrimSpace(*firstName) == "" || strings.TrimSpace(*lastName) == "" || strings.TrimSpace(*phone) == "" {
			return errors.New("--sequence, --name, shipment fields are required")
		}
		payload := map[string]any{
			"mode":               strings.ToLower(strings.TrimSpace(args[0])),
			"sequence":           strings.TrimSpace(*sequence),
			"name":               strings.TrimSpace(*name),
			"recipientAddressId": strings.TrimSpace(*recipientAddressID),
			"firstName":          strings.TrimSpace(*firstName),
			"lastName":           strings.TrimSpace(*lastName),
			"phone":              strings.TrimSpace(*phone),
			"noPo":               *noPO,
			"quoteOnly":          *quoteOnly,
			"confirm":            *confirm,
			"adaptersOn":         *adaptersOn,
			"glycerolStock":      *glycerolStock,
		}
		if strings.TrimSpace(*vectorID) != "" {
			payload["vectorId"] = strings.TrimSpace(*vectorID)
		}
		if strings.TrimSpace(*insertionPointID) != "" {
			payload["insertionPointId"] = strings.TrimSpace(*insertionPointID)
		}
		if strings.TrimSpace(*paymentMethodID) != "" {
			payload["paymentMethodId"] = strings.TrimSpace(*paymentMethodID)
		}
		if strings.TrimSpace(*projectName) != "" {
			payload["projectName"] = strings.TrimSpace(*projectName)
		}
		if strings.TrimSpace(*externalID) != "" {
			payload["externalId"] = strings.TrimSpace(*externalID)
		}
		if strings.TrimSpace(*dnaScale) != "" {
			payload["dnaScale"] = strings.TrimSpace(*dnaScale)
		}
		if strings.TrimSpace(*deliveryFormat) != "" {
			payload["deliveryFormat"] = strings.TrimSpace(*deliveryFormat)
		}
		if strings.TrimSpace(*bufferCode) != "" {
			payload["bufferCode"] = strings.TrimSpace(*bufferCode)
		}
		if *normalization > 0 {
			payload["normalization"] = *normalization
		}
		if strings.TrimSpace(*poReference) != "" {
			payload["poReference"] = strings.TrimSpace(*poReference)
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		resp, responseBody, err := apiRequest(http.MethodPost, "/api/integrations/twist/orders", string(body))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown twist-order subcommand: %s", args[0])
	}
}

func runZebra(args []string) error {
	if len(args) == 0 {
		return errors.New("zebra subcommand is required")
	}
	switch strings.ToLower(strings.TrimSpace(args[0])) {
	case "render", "print":
		fs := flag.NewFlagSet("zebra "+args[0], flag.ContinueOnError)
		fs.SetOutput(io.Discard)
		text := fs.String("text", "", "main label text")
		subtext := fs.String("subtext", "", "secondary text")
		barcode := fs.String("barcode", "", "barcode data")
		style := fs.String("style", "standard", "standard or tube")
		copies := fs.Int("copies", 1, "number of copies")
		zpl := fs.String("zpl", "", "raw zpl")
		confirm := fs.Bool("confirm", false, "confirm actual print")
		ip := fs.String("ip", "", "printer IP override")
		port := fs.Int("port", 0, "printer port override")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		payload := map[string]any{
			"text":    strings.TrimSpace(*text),
			"subtext": *subtext,
			"barcode": *barcode,
			"style":   strings.TrimSpace(*style),
			"copies":  *copies,
			"zpl":     strings.TrimSpace(*zpl),
		}
		reqPath := "/api/integrations/zebra/render"
		if strings.ToLower(strings.TrimSpace(args[0])) == "print" {
			reqPath = "/api/integrations/zebra/print"
			payload["confirm"] = *confirm
			if strings.TrimSpace(*ip) != "" {
				payload["ip"] = strings.TrimSpace(*ip)
			}
			if *port > 0 {
				payload["port"] = *port
			}
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		resp, responseBody, err := apiRequest(http.MethodPost, reqPath, string(body))
		if err != nil {
			return err
		}
		fmt.Print(responseBody)
		if resp.StatusCode >= 400 {
			return fmt.Errorf("request failed: status=%d", resp.StatusCode)
		}
		return nil
	default:
		return fmt.Errorf("unknown zebra subcommand: %s", args[0])
	}
}

func parseBodyInput(inline string, fromStdin bool) (string, error) {
	if fromStdin {
		payload, err := io.ReadAll(os.Stdin)
		if err != nil {
			return "", err
		}
		return string(payload), nil
	}
	if strings.TrimSpace(inline) != "" {
		return inline, nil
	}
	return "", nil
}

func ensureTrailingNewline(value string) string {
	if strings.HasSuffix(value, "\n") {
		return value
	}
	return value + "\n"
}

func parseFormFields(values []string) (map[string]string, error) {
	fields := make(map[string]string)
	for _, value := range values {
		parts := strings.SplitN(value, "=", 2)
		if len(parts) != 2 {
			return nil, fmt.Errorf("invalid --form value %q, expected key=value", value)
		}
		key := strings.TrimSpace(parts[0])
		if key == "" {
			return nil, fmt.Errorf("invalid --form value %q, key is empty", value)
		}
		fields[key] = parts[1]
	}
	return fields, nil
}

func buildPathWithQuery(basePath string, params url.Values) string {
	encoded := params.Encode()
	if encoded == "" {
		return basePath
	}
	return basePath + "?" + encoded
}

func formatAPIResponse(reqPath, responseBody string, raw bool) string {
	if raw {
		return ensureTrailingNewline(responseBody)
	}

	trimmed := strings.TrimSpace(responseBody)
	if trimmed == "" {
		return ""
	}
	if !strings.HasPrefix(trimmed, "{") && !strings.HasPrefix(trimmed, "[") {
		return ensureTrailingNewline(responseBody)
	}

	var parsed any
	if err := json.Unmarshal([]byte(trimmed), &parsed); err != nil {
		return ensureTrailingNewline(responseBody)
	}

	compact, changed := compactAPIResponse(reqPath, parsed)
	if !changed {
		return ensureTrailingNewline(responseBody)
	}

	payload, err := json.MarshalIndent(compact, "", "  ")
	if err != nil {
		return ensureTrailingNewline(responseBody)
	}
	return string(payload) + "\n"
}

func formatSearchResponse(scope, responseBody string, raw bool) string {
	if raw {
		return ensureTrailingNewline(responseBody)
	}

	trimmed := strings.TrimSpace(responseBody)
	if trimmed == "" {
		return ""
	}

	switch scope {
	case "entries":
		var entries []map[string]any
		if err := json.Unmarshal([]byte(trimmed), &entries); err == nil {
			return writeJSONToString(map[string]any{
				"count":   len(entries),
				"entries": summarizeEntryResults(entries),
			}, responseBody)
		}
	case "registry":
		var payload struct {
			Items []map[string]any `json:"items"`
			Total any              `json:"total"`
		}
		if err := json.Unmarshal([]byte(trimmed), &payload); err == nil {
			return writeJSONToString(map[string]any{
				"total": payload.Total,
				"items": summarizeRegistryResults(payload.Items),
			}, responseBody)
		}
	}

	return ensureTrailingNewline(responseBody)
}

func summarizeEntryResults(entries []map[string]any) []map[string]any {
	results := make([]map[string]any, 0, len(entries))
	for _, entry := range entries {
		title, ok := entry["title"]
		if !ok || !isCompactScalar(title) {
			continue
		}
		results = append(results, map[string]any{"title": title})
	}
	return results
}

func summarizeRegistryResults(items []map[string]any) []map[string]any {
	results := make([]map[string]any, 0, len(items))
	for _, item := range items {
		summary := map[string]any{}
		copyIfCompactScalar(summary, "id", item)
		copyIfCompactScalar(summary, "name", item)
		copyIfCompactScalar(summary, "kind", item)
		if len(summary) > 0 {
			results = append(results, summary)
		}
	}
	return results
}

func copyIfCompactScalar(target map[string]any, key string, source map[string]any) {
	value, ok := source[key]
	if !ok || !isCompactScalar(value) {
		return
	}
	target[key] = value
}

func writeJSONToString(value any, fallback string) string {
	payload, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return ensureTrailingNewline(fallback)
	}
	return string(payload) + "\n"
}

func compactAPIResponse(reqPath string, value any) (any, bool) {
	normalizedPath := strings.ToLower(strings.TrimSpace(reqPath))

	switch data := value.(type) {
	case []any:
		compacted, changed := compactJSONArray(data)
		if changed {
			return compacted, true
		}
	case map[string]any:
		if strings.HasPrefix(normalizedPath, "/api/registry") {
			if compacted, changed := compactRegistryResponse(data); changed {
				return compacted, true
			}
		}
		if strings.HasPrefix(normalizedPath, "/api/entries") {
			if compacted, changed := compactEntriesResponse(data); changed {
				return compacted, true
			}
		}
	}

	switch data := value.(type) {
	case []any:
		return compactJSONArray(data)
	case map[string]any:
		return compactListContainer(data)
	default:
		return value, false
	}
}

func compactEntriesResponse(data map[string]any) (any, bool) {
	if entries, ok := data["entries"].([]any); ok {
		compacted, changed := compactEntryTitleArray(entries)
		if !changed {
			return nil, false
		}
		out := map[string]any{"entries": compacted}
		if path, ok := data["path"]; ok {
			out["path"] = path
		}
		return out, true
	}
	return nil, false
}

func compactEntryTitleArray(items []any) ([]any, bool) {
	compacted := make([]any, 0, len(items))
	changed := false
	for _, item := range items {
		objectItem, ok := item.(map[string]any)
		if !ok {
			compacted = append(compacted, item)
			continue
		}
		title, exists := objectItem["title"]
		if !exists || !isCompactScalar(title) {
			compacted = append(compacted, item)
			continue
		}
		compacted = append(compacted, map[string]any{"title": title})
		if len(objectItem) > 1 {
			changed = true
		}
	}
	return compacted, changed
}

func compactRegistryResponse(data map[string]any) (any, bool) {
	if items, ok := data["items"].([]any); ok {
		compacted, changed := compactJSONArray(items)
		if !changed {
			return nil, false
		}
		out := map[string]any{"items": compacted}
		if total, ok := data["total"]; ok {
			out["total"] = total
		}
		if summary, ok := data["summary"]; ok {
			out["summary"] = summary
		}
		if kind, ok := data["kind"]; ok {
			out["kind"] = kind
		}
		return out, true
	}
	return nil, false
}

func compactListContainer(data map[string]any) (any, bool) {
	for _, key := range []string{"items", "entries", "skills", "rows"} {
		rawItems, ok := data[key]
		if !ok {
			continue
		}
		items, ok := rawItems.([]any)
		if !ok {
			continue
		}
		compacted, changed := compactJSONArray(items)
		if !changed {
			continue
		}
		out := map[string]any{key: compacted}
		for _, passthroughKey := range []string{"path", "total", "summary", "kind", "label", "createdCount", "failedCount"} {
			if passthrough, exists := data[passthroughKey]; exists {
				out[passthroughKey] = passthrough
			}
		}
		return out, true
	}
	return nil, false
}

func compactJSONArray(items []any) ([]any, bool) {
	compacted := make([]any, 0, len(items))
	changed := false
	for _, item := range items {
		if objectItem, ok := item.(map[string]any); ok {
			if summary, ok := compactJSONObject(objectItem); ok {
				compacted = append(compacted, summary)
				changed = true
				continue
			}
		}
		compacted = append(compacted, item)
	}
	return compacted, changed
}

func compactJSONObject(data map[string]any) (map[string]any, bool) {
	keysToKeep := []string{
		"id",
		"title",
		"name",
		"kind",
		"project",
		"path",
		"scope",
		"label",
		"status",
		"createdAt",
		"updatedAt",
	}

	out := make(map[string]any)
	for _, key := range keysToKeep {
		value, ok := data[key]
		if !ok || !isCompactScalar(value) {
			continue
		}
		out[key] = value
	}

	if len(out) == 0 {
		return nil, false
	}
	if len(out) == len(data) {
		return nil, false
	}

	hasIdentifier := false
	for _, key := range []string{"id", "title", "name", "path", "label"} {
		if _, ok := out[key]; ok {
			hasIdentifier = true
			break
		}
	}
	if !hasIdentifier {
		return nil, false
	}

	return out, true
}

func isCompactScalar(value any) bool {
	switch value.(type) {
	case nil, bool, string,
		float64, float32,
		int, int8, int16, int32, int64,
		uint, uint8, uint16, uint32, uint64:
		return true
	default:
		return false
	}
}

func apiRequest(method, reqPath, body string) (*http.Response, string, error) {
	var bodyReader io.Reader
	contentType := ""
	if body != "" {
		bodyReader = bytes.NewBufferString(body)
		contentType = "application/json"
	}
	return apiRequestWithBody(method, reqPath, bodyReader, contentType)
}

func apiMultipartRequest(
	method, reqPath, fileFieldName, fileName string,
	fileBytes []byte,
	formData map[string]string,
) (*http.Response, string, error) {
	var payload bytes.Buffer
	writer := multipart.NewWriter(&payload)
	fileWriter, err := writer.CreateFormFile(fileFieldName, fileName)
	if err != nil {
		return nil, "", err
	}
	if _, err := fileWriter.Write(fileBytes); err != nil {
		return nil, "", err
	}
	for key, value := range formData {
		if err := writer.WriteField(key, value); err != nil {
			return nil, "", err
		}
	}
	if err := writer.Close(); err != nil {
		return nil, "", err
	}
	return apiRequestWithBody(method, reqPath, &payload, writer.FormDataContentType())
}

func apiRequestWithBody(method, reqPath string, body io.Reader, contentType string) (*http.Response, string, error) {
	cleanPath := strings.TrimSpace(reqPath)
	if cleanPath == "" {
		return nil, "", errors.New("empty path")
	}
	if !strings.HasPrefix(cleanPath, "/") {
		cleanPath = "/" + cleanPath
	}
	baseURL := apiBaseURL()
	if baseURL == "" {
		return nil, "", errors.New("missing LABBOOK_API_BASE_URL or BENCHOS_AGENT_LABBOOK_API_BASE_URL")
	}
	url := strings.TrimRight(baseURL, "/") + cleanPath
	req, err := http.NewRequest(method, url, body)
	if err != nil {
		return nil, "", err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	token := firstNonEmpty(os.Getenv("LABBOOK_AGENT_TOKEN"), os.Getenv("BENCHOS_AGENT_TOKEN"))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}

	client := &http.Client{Timeout: 45 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()

	responseBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, "", err
	}
	return resp, string(responseBytes), nil
}

func ensureMemoryFiles(now time.Time) (map[string]string, error) {
	memRoot := memoryRoot()
	if err := os.MkdirAll(memRoot, 0o755); err != nil {
		return nil, err
	}

	longtermPath := filepath.Join(memRoot, "longterm_memory.md")
	if _, err := ensureFile(longtermPath, "# Long-term Memory\n\n- Durable lab facts and preferences.\n"); err != nil {
		return nil, err
	}

	today := now.Format("2006-01-02")
	yesterday := now.AddDate(0, 0, -1).Format("2006-01-02")
	todayPath := filepath.Join(memRoot, today+".md")
	yesterdayPath := filepath.Join(memRoot, yesterday+".md")
	if _, err := ensureFile(todayPath, fmt.Sprintf("# %s\n\n- Session notes.\n", today)); err != nil {
		return nil, err
	}
	if _, err := ensureFile(yesterdayPath, fmt.Sprintf("# %s\n\n- Backfill notes as needed.\n", yesterday)); err != nil {
		return nil, err
	}

	return map[string]string{
		"root":      memRoot,
		"longterm":  longtermPath,
		"today":     todayPath,
		"yesterday": yesterdayPath,
	}, nil
}

func collectSkillsFromRoot(root string, scope string) ([]skillListEntry, error) {
	if strings.TrimSpace(root) == "" {
		return []skillListEntry{}, nil
	}
	info, err := os.Stat(root)
	if err != nil {
		if os.IsNotExist(err) {
			return []skillListEntry{}, nil
		}
		return nil, err
	}
	if !info.IsDir() {
		return []skillListEntry{}, nil
	}

	entries := []skillListEntry{}
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return nil
		}
		if !d.IsDir() {
			return nil
		}
		skillPath := filepath.Join(path, "SKILL.md")
		if _, err := os.Stat(skillPath); err != nil {
			return nil
		}
		relPath, _ := filepath.Rel(root, path)
		if relPath == "." {
			relPath = ""
		}
		name, description := readSkillMetadata(skillPath)
		if strings.TrimSpace(name) == "" {
			name = filepath.Base(path)
		}
		entries = append(entries, skillListEntry{
			Scope:       scope,
			Name:        name,
			Description: description,
			Path:        filepath.ToSlash(relPath),
		})
		return nil
	})
	if err != nil {
		return nil, err
	}
	return entries, nil
}

func readSkillMetadata(skillFilePath string) (string, string) {
	contentBytes, err := os.ReadFile(skillFilePath)
	if err != nil {
		return "", ""
	}
	lines := strings.Split(string(contentBytes), "\n")
	name := ""
	description := ""
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(strings.ToLower(trimmed), "name:") && name == "" {
			name = strings.TrimSpace(trimmed[len("name:"):])
			continue
		}
		if strings.HasPrefix(strings.ToLower(trimmed), "description:") && description == "" {
			description = strings.TrimSpace(trimmed[len("description:"):])
			continue
		}
		if strings.HasPrefix(trimmed, "# ") && name == "" {
			name = strings.TrimSpace(trimmed[2:])
			continue
		}
		if description == "" && trimmed != "" && !strings.HasPrefix(trimmed, "#") && trimmed != "---" {
			description = trimmed
		}
		if name != "" && description != "" {
			break
		}
	}
	return name, description
}

func ensureFile(path, defaultContent string) (bool, error) {
	if _, err := os.Stat(path); err == nil {
		return false, nil
	} else if !os.IsNotExist(err) {
		return false, err
	}
	if err := os.WriteFile(path, []byte(defaultContent), 0o644); err != nil {
		return false, err
	}
	return true, nil
}

func appendText(path, text string) error {
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = f.WriteString(text)
	return err
}

func workspaceRoot() string {
	root := strings.TrimSpace(os.Getenv("BENCHOS_WORKSPACE_DIR"))
	if root == "" {
		root = defaultWorkspaceRoot
	}
	return root
}

func memoryRoot() string {
	return filepath.Join(workspaceRoot(), memoryDirName)
}

func userSkillsRoot() string {
	root := strings.TrimSpace(os.Getenv("BENCHOS_USER_SKILLS_DIR"))
	if root == "" {
		root = defaultUserSkillsDir
	}
	return root
}

func sharedSkillsRoot() string {
	root := strings.TrimSpace(os.Getenv("BENCHOS_SHARED_SKILLS_DIR"))
	if root == "" {
		root = defaultSharedSkills
	}
	return root
}

func slugifySkillName(value string) string {
	raw := strings.ToLower(strings.TrimSpace(value))
	if raw == "" {
		return ""
	}
	builder := strings.Builder{}
	lastDash := false
	for _, ch := range raw {
		isAlphaNum := (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
		if isAlphaNum {
			builder.WriteRune(ch)
			lastDash = false
			continue
		}
		if !lastDash {
			builder.WriteRune('-')
			lastDash = true
		}
	}
	out := strings.Trim(builder.String(), "-")
	if out == "" {
		return "skill"
	}
	return out
}

func normalizeSkillRelativePath(raw string) (string, error) {
	normalized := strings.ReplaceAll(strings.TrimSpace(raw), "\\", "/")
	normalized = strings.TrimLeft(normalized, "/")
	normalized = strings.TrimSpace(normalized)
	if normalized == "" {
		return "", errors.New("skill path cannot be empty")
	}
	if strings.Contains(normalized, "..") {
		return "", errors.New("skill path cannot contain '..'")
	}
	return normalized, nil
}

func resolveWorkspacePath(relativePath string, allowRoot bool) (string, error) {
	rootAbs, err := filepath.Abs(workspaceRoot())
	if err != nil {
		return "", err
	}
	rel := strings.TrimSpace(relativePath)
	if rel == "" {
		rel = "."
	}
	targetAbs, err := filepath.Abs(filepath.Join(rootAbs, rel))
	if err != nil {
		return "", err
	}
	if targetAbs != rootAbs && !strings.HasPrefix(targetAbs, rootAbs+string(os.PathSeparator)) {
		return "", fmt.Errorf("path escapes workspace: %s", relativePath)
	}
	if !allowRoot && targetAbs == rootAbs {
		return "", errors.New("workspace root is not allowed for this operation")
	}
	return targetAbs, nil
}

func isWorkspaceShadowSkillsPath(targetAbs string) bool {
	shadowRoot := filepath.Join(workspaceRoot(), "skills")
	if targetAbs == shadowRoot {
		return true
	}
	return strings.HasPrefix(targetAbs, shadowRoot+string(os.PathSeparator))
}

func apiBaseURL() string {
	return firstNonEmpty(
		strings.TrimSpace(os.Getenv("BENCHOS_AGENT_LABBOOK_API_BASE_URL")),
		strings.TrimSpace(os.Getenv("LABBOOK_API_BASE_URL")),
	)
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func writeJSON(v any) error {
	payload, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	fmt.Println(string(payload))
	return nil
}

func must(err error) {
	if err != nil {
		exitError(err.Error())
	}
}

func exitError(message string) {
	fmt.Fprintln(os.Stderr, "Error:", message)
	os.Exit(1)
}
