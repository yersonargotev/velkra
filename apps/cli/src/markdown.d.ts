/** Markdown imported as text, as `import skill from "./SKILL.md" with { type: "text" }`. */
declare module "*.md" {
  const text: string;
  export default text;
}
