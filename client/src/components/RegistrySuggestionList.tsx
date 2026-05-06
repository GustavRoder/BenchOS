import React, { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import type { RegistryItem } from "../types";

type Props = {
  items: RegistryItem[];
  command: (item: RegistryItem) => void;
};

const RegistrySuggestionList = forwardRef<{ onKeyDown: (props: { event: KeyboardEvent }) => boolean }, Props>(
  function RegistrySuggestionListInner(props, ref) {
    const [selectedIndex, setSelectedIndex] = useState(0);

    useEffect(() => {
      setSelectedIndex(0);
    }, [props.items]);

    useImperativeHandle(ref, () => ({
      onKeyDown: ({ event }: { event: KeyboardEvent }) => {
        if (!props.items.length) return false;

        if (event.key === "ArrowUp") {
          setSelectedIndex((selectedIndex + props.items.length - 1) % props.items.length);
          return true;
        }

        if (event.key === "ArrowDown") {
          setSelectedIndex((selectedIndex + 1) % props.items.length);
          return true;
        }

        if (event.key === "Enter") {
          props.command(props.items[selectedIndex]);
          return true;
        }

        return false;
      }
    }));

    return (
      <div className="registry-suggestion-list">
        {props.items.length === 0 ? (
          <div className="registry-suggestion-empty">No results</div>
        ) : (
          props.items.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={`registry-suggestion-item ${index === selectedIndex ? "is-selected" : ""}`}
              onClick={() => props.command(item)}
            >
              <span className="registry-suggestion-kind">{item.kind}</span>
              <span className="registry-suggestion-name">{item.name}</span>
            </button>
          ))
        )}
      </div>
    );
  }
);

export default RegistrySuggestionList;
