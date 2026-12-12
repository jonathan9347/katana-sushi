import { useEffect, useState } from "react";
import { Check, CircleHelp, Info, Search } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Chip } from "../../components/ui/Chip";
import { Dialog } from "../../components/ui/dialog";
import { Drawer } from "../../components/ui/Drawer";
import { EmptyState } from "../../components/ui/EmptyState";
import { Input } from "../../components/ui/Input";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { Select } from "../../components/ui/select";
import { Skeleton } from "../../components/ui/Skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../components/ui/table";
import { Tabs } from "../../components/ui/tabs";

const colorTokens = [
  "--color-brand-700",
  "--color-brand-600",
  "--color-brand-500",
  "--color-brand-100",
  "--color-washi",
  "--color-surface",
  "--color-surface-muted",
  "--color-surface-strong",
  "--color-ink",
  "--color-text-muted",
  "--color-border",
  "--color-border-strong",
  "--color-success",
  "--color-success-bg",
  "--color-warning",
  "--color-warning-bg",
  "--color-danger",
  "--color-danger-bg",
  "--color-info",
  "--color-info-bg"
];
const typeTokens = [
  "--type-display-1",
  "--type-display-2",
  "--type-heading-1",
  "--type-heading-2",
  "--type-heading-3",
  "--type-body-lg",
  "--type-body",
  "--type-body-sm",
  "--type-label",
  "--type-data"
];
const spacingTokens = ["--space-0-5", "--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6", "--space-8", "--space-10", "--space-12", "--space-16", "--space-20"];
const radiusTokens = ["--radius-sm", "--radius-md", "--radius-lg", "--radius-xl", "--radius-pill"];
const shadowTokens = ["--shadow-none", "--shadow-1", "--shadow-2", "--shadow-3", "--shadow-4"];
const layerTokens = ["--z-base", "--z-sticky", "--z-dropdown", "--z-overlay", "--z-dialog", "--z-drawer", "--z-toast", "--z-system"];
const motionTokens = ["--motion-fast", "--motion-quick", "--motion-base", "--motion-dialog", "--motion-list", "--motion-toast", "--motion-spinner", "--motion-shimmer"];
const options = [
  { value: "salmon", label: "Salmon" },
  { value: "tuna", label: "Tuna" },
  { value: "avocado", label: "Avocado" }
];

function TokenLabels({ tokens }: { tokens: string[] }) {
  return <div className="design-preview__token-list">{tokens.map((token) => <code key={token}>{token}</code>)}</div>;
}

export default function DesignPreview() {
  const [previewTheme, setPreviewTheme] = useState(document.documentElement.getAttribute("data-theme") ?? "light");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTab, setSelectedTab] = useState("overview");
  const [selectedOption, setSelectedOption] = useState("salmon");
  const [selectedChip, setSelectedChip] = useState(true);

  useEffect(() => {
    const previousTheme = document.documentElement.getAttribute("data-theme");
    return () => {
      if (previousTheme) document.documentElement.setAttribute("data-theme", previousTheme);
      else document.documentElement.removeAttribute("data-theme");
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", previewTheme);
  }, [previewTheme]);

  function showToast(kind: "success" | "error" | "warning") {
    window.dispatchEvent(new CustomEvent("katana-toast", {
      detail: { message: `Preview ${kind} notification`, kind }
    }));
  }

  return (
    <main className="design-preview">
      <div className="design-preview__shell">
        <header className="design-preview__header">
          <p className="design-preview__eyebrow">Internal · Development only</p>
          <h1>Design foundations</h1>
          <p>Token and shared component preview. Changes here are not visible in production.</p>
          <div className="design-preview__row">
            <Button variant="outline" onClick={() => setPreviewTheme((theme) => theme === "dark" ? "light" : "dark")}>
              Preview {previewTheme === "dark" ? "light" : "dark"} theme
            </Button>
          </div>
        </header>

        <div className="design-preview__grid">
          <section className="design-preview__section design-preview__section--wide" aria-labelledby="preview-colors">
            <h2 id="preview-colors">Color tokens</h2>
            <div className="design-preview__swatches">
              {colorTokens.map((token) => (
                <div key={token} className="design-preview__swatch">
                  <span style={{ background: `var(${token})` }} aria-hidden="true" />
                  <code>{token}</code>
                  <span>{getComputedStyle(document.documentElement).getPropertyValue(token).trim()}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-type">
            <h2 id="preview-type">Typography and numbers</h2>
            <TokenLabels tokens={typeTokens} />
            <p className="design-preview__font-display">Syne display</p>
            <p className="design-preview__font-body">Zen Kaku Gothic New · Staff and customer body</p>
            <p className="design-preview__price">¥12,345.00 <span>Tabular numerals</span></p>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-spacing">
            <h2 id="preview-spacing">Spacing scale</h2>
            <div className="design-preview__spacing">
              {spacingTokens.map((token) => (
                <div key={token}><span style={{ width: `var(${token})` }} /><code>{token}</code></div>
              ))}
            </div>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-shapes">
            <h2 id="preview-shapes">Radius, elevation and layers</h2>
            <div className="design-preview__scale">
              {radiusTokens.map((token) => <span key={token} style={{ borderRadius: `var(${token})` }}>{token}</span>)}
            </div>
            <div className="design-preview__scale">
              {shadowTokens.map((token) => <span key={token} style={{ boxShadow: `var(${token})` }}>{token}</span>)}
            </div>
            <TokenLabels tokens={layerTokens} />
            <TokenLabels tokens={motionTokens} />
          </section>

          <section className="design-preview__section" aria-labelledby="preview-buttons">
            <h2 id="preview-buttons">Buttons and chips</h2>
            <div className="design-preview__row">
              <Button>Primary</Button>
              <Button variant="outline">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Danger</Button>
              <Button disabled>Disabled</Button>
            </div>
            <div className="design-preview__row">
              <Chip selected={selectedChip} onClick={() => setSelectedChip((selected) => !selected)}>Selected chip</Chip>
              <Chip>Default chip</Chip>
              <Button variant="outline" aria-label="Help"><CircleHelp size={18} /></Button>
            </div>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-fields">
            <h2 id="preview-fields">Inputs and selects</h2>
            <label className="design-preview__field">Text input <Input placeholder="Enter a value" /></label>
            <label className="design-preview__field">Native select
              <Select defaultValue="today" aria-label="Native select">
                <option value="today">Today</option><option value="week">This week</option>
              </Select>
            </label>
            <label className="design-preview__field">Searchable select
              <SearchableSelect value={selectedOption} options={options} onChange={setSelectedOption} placeholder="Search materials" ariaLabel="Preview material" clearable />
            </label>
            <label className="design-preview__field">Disabled input <Input disabled value="Disabled" readOnly /></label>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-badges">
            <h2 id="preview-badges">Badges and toasts</h2>
            <div className="design-preview__row">
              <Badge>Neutral</Badge><Badge variant="success">Success</Badge><Badge variant="warning">Warning</Badge>
              <Badge variant="danger">Danger</Badge><Badge variant="info">Info</Badge>
            </div>
            <div className="design-preview__row">
              <Button variant="outline" onClick={() => showToast("success")}><Check size={16} /> Success toast</Button>
              <Button variant="outline" onClick={() => showToast("warning")}><Info size={16} /> Warning toast</Button>
              <Button variant="outline" onClick={() => showToast("error")}>Error toast</Button>
            </div>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-tabs">
            <h2 id="preview-tabs">Tabs and data table</h2>
            <Tabs
              tabs={[{ id: "overview", label: "Overview" }, { id: "activity", label: "Activity" }]}
              value={selectedTab}
              onChange={setSelectedTab}
              label="Preview sections"
              idPrefix="design-preview-tab"
              panelId="design-preview-panel"
            />
            <div id="design-preview-panel" role="tabpanel" className="design-preview__tab-panel">
              {selectedTab === "overview" ? "Selected tab content" : "Activity tab content"}
            </div>
            <Table aria-label="Preview data table">
              <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Price</TableHead></TableRow></TableHeader>
              <TableBody><TableRow><TableCell>Salmon roll</TableCell><TableCell className="ui-data">¥1,250</TableCell></TableRow></TableBody>
            </Table>
          </section>

          <section className="design-preview__section" aria-labelledby="preview-feedback">
            <h2 id="preview-feedback">Cards and feedback states</h2>
            <Card>
              <CardHeader><CardTitle>Card title</CardTitle></CardHeader>
              <CardContent>Surface, border, typography and elevation using shared tokens.</CardContent>
            </Card>
            <Skeleton rows={3} label="Preview loading content" />
            <EmptyState title="Nothing here yet" description="An empty state with a useful next step." icon={<Search size={20} />} action={<Button size="sm">Add an item</Button>} />
          </section>

          <section className="design-preview__section" aria-labelledby="preview-overlays">
            <h2 id="preview-overlays">Dialogs and drawers</h2>
            <div className="design-preview__row">
              <Button onClick={() => setDialogOpen(true)}>Open dialog</Button>
              <Button variant="outline" onClick={() => setDrawerOpen(true)}>Open drawer</Button>
            </div>
          </section>
        </div>
      </div>
      <Dialog open={dialogOpen} title="Preview dialog" onClose={() => setDialogOpen(false)}>
        <p>Dialog focus, spacing, surface, border and elevation preview.</p>
      </Dialog>
      <Drawer open={drawerOpen} title="Preview drawer" onClose={() => setDrawerOpen(false)}>
        <div className="design-preview__drawer-content">
          <h2>Preview drawer</h2><p>Drawer surface, focus and motion preview.</p>
          <Button onClick={() => setDrawerOpen(false)}>Close drawer</Button>
        </div>
      </Drawer>
    </main>
  );
}
