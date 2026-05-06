import React, { forwardRef, useEffect, useImperativeHandle, useState } from "react";

type Item = {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
};

type Props<T extends Item> = {
  items: T[];
  command: (item: T) => void;
  emptyLabel?: string;
};

const AtCommandSuggestionList = forwardRef<{ onKeyDown: (props: { event: KeyboardEvent }) => boolean }, Props<Item>>(
  function AtCommandSuggestionListInner(props, ref) {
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
      <div className="slash-menu">
        {props.items.length === 0 ? (
          <div className="slash-menu-empty">{props.emptyLabel ?? "No results"}</div>
        ) : (
          props.items.map((item, index) => (
            <button
              type="button"
              key={item.id}
              className={`slash-menu-item ${index === selectedIndex ? "is-selected" : ""}`}
              onMouseDown={(event) => {
                event.preventDefault();
                props.command(item);
              }}
            >
              <span className="slash-menu-icon">{item.icon}</span>
              <span className="slash-menu-text">
                <span className="slash-menu-label">{item.label}</span>
                <span className="slash-menu-description">{item.description}</span>
              </span>
            </button>
          ))
        )}
      </div>
    );
  }
);

export default AtCommandSuggestionList;
