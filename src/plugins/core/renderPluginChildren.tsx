import React from 'react'

export function renderPluginChildren(children: React.ComponentType[]) {
  // Appender keeps registration order. Component names can collide or change during minification.
  return children.map((Child, index) => (
    // oxlint-disable-next-line react/no-array-index-key
    <Child key={index} />
  ))
}
