import type * as Mdast from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import type { MdxJsxFlowElement } from 'mdast-util-mdx'

export function withBlockChildren<T extends ContainerDirective | MdxJsxFlowElement>(node: T, children: Mdast.RootContent[]): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- These fixture editors use block mode, which exports flow children.
  return { ...node, children: children as T['children'] }
}
