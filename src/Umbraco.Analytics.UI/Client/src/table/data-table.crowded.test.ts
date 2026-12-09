// A crowded table: more columns than room, as on Umbraco Forms' analytics overview (issue #53).
import { describe, expect, it } from "vitest";
import { html } from "#platform/lit";
import "#platform/uui";
import { render } from "vitest-browser-lit";
import { axeRun } from "../internal/test/a11y.js";
import { settle, shadow, type UauiTestElement } from "../internal/test/dom.js";
import "./data-table.element.js";
import "./cells/index.js";
import { UAUI_TABLE_CELL } from "./cells/cell-names.js";

const num = (key: string, label: string) => ({ key, label, elementName: UAUI_TABLE_CELL.number, align: "end" as const });

// Like the Forms overview: a form name column, then eight number columns with two-word headers.
const columns = [
    { key: "name", label: "Form", elementName: UAUI_TABLE_CELL.link, meta: { hrefKey: "href" } },
    num("submissions", "Submissions"),
    num("unique", "Unique members"),
    num("conversion", "Conversion rate"),
    num("abandoned", "Abandoned"),
    num("completion", "Completion"),
    num("workflow", "Workflow errors"),
    num("retention", "Retention (days)"),
    num("files", "Uploaded files"),
];
const rows = ["Feedback Survey", "Contact us", "Newsletter sign-up", "Event registration form", "Job application"].map((name, i) => ({
    name,
    href: "#",
    submissions: 1200 + i,
    unique: 800 + i,
    conversion: 42,
    abandoned: 12,
    completion: 95,
    workflow: 3,
    retention: 365,
    files: 18,
}));

const LONG_URL = "https://example.com/products/category/a-very-long-product-slug-with-many-words?utm_source=newsletter&utm_campaign=winter";
const urlColumns = [
    { key: "url", label: "Page URL", elementName: UAUI_TABLE_CELL.link, meta: { hrefKey: "url" } },
    num("views", "Pageviews"),
    num("sessions", "Page sessions"),
];
const urlRows = [{ url: LONG_URL, views: 210, sessions: 32 }];

async function renderTable(width: number, style = "", cols: unknown[] = columns, data: unknown[] = rows): Promise<{ host: HTMLElement; el: UauiTestElement }> {
    const host = render(
        html`<div style="width: ${width}px; background: var(--uui-color-surface); color: var(--uui-color-text)">
            <uaui-data-table label="Forms" style=${style} .columns=${cols} .rows=${data}></uaui-data-table>
        </div>`,
    ).container.querySelector("div")!;
    const el = host.querySelector("uaui-data-table") as unknown as UauiTestElement;
    await settle(el);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await settle(el);
    return { host, el };
}

/** Every non-blank text node under `root`, through shadow roots and slots. */
function textNodes(root: Node): Text[] {
    const found: Text[] = [];
    const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) found.push(node as Text);
        if (node instanceof Element && node.shadowRoot) walk(node.shadowRoot);
        if (node instanceof HTMLSlotElement) node.assignedNodes().forEach(walk);
        node.childNodes.forEach(walk);
    };
    walk(root);
    return [...new Set(found)];
}

/** How many lines the text (or part of it) is drawn on. */
function lineTops(node: Text, start = 0, end = node.length): number {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
}

/** Words in the first column that were broken across two lines. A hyphen ends a word: "sign-" and "up" may go on two lines. */
function brokenWords(el: Element): string[] {
    const cells = shadow(el).querySelectorAll("uui-table-row:not(.column-toolbar) uui-table-cell:first-child");
    return [...cells].flatMap((cell) =>
        textNodes(cell).flatMap((text) => [...(text.textContent ?? "").matchAll(/[^\s-]+-?/g)].filter((m) => lineTops(text, m.index!, m.index! + m[0].length) > 1).map((m) => m[0])),
    );
}

/** Headers whose label takes more than one line. */
function wrappedHeaders(el: Element): string[] {
    return [...shadow(el).querySelectorAll("uui-table-head-cell")].flatMap((cell) => textNodes(cell).filter((text) => lineTops(text) > 1).map((text) => text.textContent!.trim()));
}

const scroller = (el: Element) => shadow(el).querySelector<HTMLElement>(".scroll")!;
const firstColumnWidth = (el: Element) => shadow(el).querySelector("uui-table-head-cell")!.getBoundingClientRect().width;

/**
 * How wide the columns get with one-line headers and every column at its narrowest, in this browser and its fonts.
 * Widths in px would pass or fail with the fonts installed: Linux CI fits the Forms table in 1144px.
 */
async function narrowestWidth(): Promise<number> {
    const { el } = await renderTable(100);
    return scroller(el).scrollWidth;
}

/** A width the one-line headers don't fit in, so the table is crowded in every browser. */
async function crowdedWidth(): Promise<number> {
    return (await narrowestWidth()) - 80;
}

describe("Feature: a crowded table keeps words whole", () => {
    describe("Scenario: nine columns with less room than their one-line headers need, as on the Forms overview", () => {
        it("keeps the form name column at least 12 characters wide", async () => {
            const { el } = await renderTable(await crowdedWidth());
            const cell = shadow(el).querySelector("uui-table-row:not(.column-toolbar) uaui-link-cell")!;
            const floor = parseFloat(getComputedStyle(cell).minWidth);
            expect(floor).toBeGreaterThan(0);
            expect(cell.getBoundingClientRect().width).toBeGreaterThanOrEqual(floor - 0.5);
        });

        it("breaks no form name inside a word", async () => {
            const { el } = await renderTable(await crowdedWidth());
            expect(brokenWords(el)).toEqual([]);
        });

        it("keeps every header on one line", async () => {
            const { el } = await renderTable(await crowdedWidth());
            expect(wrappedHeaders(el)).toEqual([]);
        });

        it("has no accessibility violations", async () => {
            const { host } = await renderTable(await crowdedWidth());
            expect(await axeRun(host)).toHaveNoViolations();
        });
    });

    describe("Scenario: a long URL in a narrow table", () => {
        it("still wraps the URL rather than widen its column to the URL's length", async () => {
            const { el } = await renderTable(420, "", urlColumns, urlRows);
            const text = textNodes(shadow(el).querySelector("uui-table-row:not(.column-toolbar) uui-table-cell")!)[0];
            expect(lineTops(text)).toBeGreaterThan(1);
        });
    });
});

describe("Feature: --uaui-table-header-wrap lets header labels wrap", () => {
    describe("Scenario: set to wrap, in a crowded table", () => {
        it("wraps some header labels", async () => {
            const { el } = await renderTable(await crowdedWidth(), "--uaui-table-header-wrap: wrap");
            expect(wrappedHeaders(el).length).toBeGreaterThan(0);
        });

        it("gives the form name column more width than one-line headers leave it", async () => {
            const { el: oneLine } = await renderTable(await crowdedWidth());
            const { el: wrapping } = await renderTable(await crowdedWidth(), "--uaui-table-header-wrap: wrap");
            expect(firstColumnWidth(wrapping)).toBeGreaterThan(firstColumnWidth(oneLine));
        });

        it("needs less sideways scrolling than one-line headers", async () => {
            const { el: oneLine } = await renderTable(await crowdedWidth());
            const { el: wrapping } = await renderTable(await crowdedWidth(), "--uaui-table-header-wrap: wrap");
            expect(scroller(wrapping).scrollWidth).toBeLessThan(scroller(oneLine).scrollWidth);
        });

        it("has no accessibility violations", async () => {
            const { host } = await renderTable(await crowdedWidth(), "--uaui-table-header-wrap: wrap");
            expect(await axeRun(host)).toHaveNoViolations();
        });
    });

    describe("Scenario: set to wrap, with room for every label", () => {
        it("keeps every header on one line", async () => {
            const { el } = await renderTable(2 * (await narrowestWidth()), "--uaui-table-header-wrap: wrap");
            expect(wrappedHeaders(el)).toEqual([]);
        });
    });
});
