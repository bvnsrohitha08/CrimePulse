import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, X, Check, Loader2 } from 'lucide-react';
import { cn } from '../../utils/cn';
import { filterOptions } from '../../utils/predictionSelection';

/**
 * Accessible, keyboard-navigable searchable combobox matching CrimePulse's UI system.
 * Preserves exact dataset identifiers internally while allowing case-insensitive search.
 */
export function SearchableSelect({
  id,
  options = [],
  value = '',
  onChange,
  placeholder = 'Search or select...',
  disabled = false,
  isLoading = false,
  emptyMessage = 'No matching options found.',
  hasError = false,
  ariaDescribedBy,
  ariaLabel,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(value || '');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const listboxId = `${id}-listbox`;

  // Keep input text synchronized with external value changes (e.g., reset or sample load)
  useEffect(() => {
    setSearchQuery(value || '');
  }, [value]);

  const filteredOptions = useMemo(() => {
    // When closed or when input matches the currently selected value verbatim, show all options on open
    if (!isOpen) return options;
    if (value && searchQuery === value) return options;
    return filterOptions(options, searchQuery);
  }, [options, searchQuery, value, isOpen]);

  // Clamp highlighted index when filtered list shrinks
  useEffect(() => {
    if (highlightedIndex >= filteredOptions.length) {
      setHighlightedIndex(0);
    }
  }, [filteredOptions.length, highlightedIndex]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setSearchQuery(value || '');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen, value]);

  // Scroll highlighted item into view on keyboard navigation
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-option-index="${highlightedIndex}"]`);
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const handleSelectOption = (option) => {
    setSearchQuery(option);
    setIsOpen(false);
    onChange?.(option);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    setSearchQuery('');
    setIsOpen(false);
    onChange?.('');
    inputRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(0);
      } else if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(Math.max(filteredOptions.length - 1, 0));
      } else if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
    } else if (e.key === 'Home' && isOpen && filteredOptions.length > 0) {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === 'End' && isOpen && filteredOptions.length > 0) {
      e.preventDefault();
      setHighlightedIndex(filteredOptions.length - 1);
    } else if (e.key === 'Enter' && isOpen) {
      if (filteredOptions.length > 0 && filteredOptions[highlightedIndex] !== undefined) {
        e.preventDefault();
        handleSelectOption(filteredOptions[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setSearchQuery(value || '');
      }
    } else if (e.key === 'Tab') {
      if (isOpen) {
        setIsOpen(false);
        setSearchQuery(value || '');
      }
    }
  };

  const activeOptionId =
    isOpen && filteredOptions.length > 0 ? `${id}-option-${highlightedIndex}` : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          aria-label={ariaLabel}
          disabled={disabled}
          value={searchQuery}
          placeholder={isLoading ? 'Loading options...' : placeholder}
          onFocus={() => {
            if (!disabled) {
              setIsOpen(true);
              setHighlightedIndex(0);
            }
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            setSearchQuery(nextText);
            setIsOpen(true);
            setHighlightedIndex(0);
            // If user clears the input manually, clear selection
            if (!nextText.trim() && value) {
              onChange?.('');
            }
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            'flex h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-16 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:border-brand-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 transition-shadow',
            hasError && 'border-rose-400 focus-visible:ring-rose-500 focus-visible:border-rose-500'
          )}
        />

        <div className="absolute right-2 flex items-center gap-1">
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-brand-600 mr-1" />
          ) : (
            <>
              {value && !disabled && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear selection"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                tabIndex={-1}
                disabled={disabled}
                onClick={() => {
                  if (!disabled) {
                    setIsOpen((prev) => !prev);
                    inputRef.current?.focus();
                  }
                }}
                aria-label="Toggle options"
                className="rounded p-1 text-slate-400 hover:text-slate-600 disabled:opacity-50"
              >
                <ChevronDown
                  className={cn('h-4 w-4 transition-transform duration-150', isOpen && 'rotate-180')}
                />
              </button>
            </>
          )}
        </div>
      </div>

      {isOpen && !disabled && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg"
        >
          {isLoading ? (
            <li className="flex items-center gap-2 px-3 py-2.5 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
              <span>Loading dataset options...</span>
            </li>
          ) : filteredOptions.length === 0 ? (
            <li className="px-3 py-2.5 text-xs text-slate-500">{emptyMessage}</li>
          ) : (
            filteredOptions.map((option, idx) => {
              const isSelected = option === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <li
                  key={option}
                  id={`${id}-option-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  data-option-index={idx}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectOption(option);
                  }}
                  className={cn(
                    'flex cursor-pointer items-center justify-between px-3 py-2 text-xs transition-colors',
                    isHighlighted ? 'bg-brand-50 text-brand-900' : 'text-slate-700',
                    isSelected && 'font-semibold text-brand-700'
                  )}
                >
                  <span className="truncate">{option}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" />}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
