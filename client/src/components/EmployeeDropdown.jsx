import React, { useState } from 'react';
import { Dropdown } from 'react-bootstrap';

const EmployeeDropdown = ({ label, placeholder = 'Select', employees, name, value, onChange, disabled, byName }) => {
  const [search, setSearch] = useState('');
  const getValue = (employee) => byName ? employee.full_name : String(employee.id);
  const selected = employees.find(employee => getValue(employee) === value);
  const query = search.trim().toLowerCase();
  const matches = employees.filter(employee => employee.full_name.toLowerCase().includes(query));

  return (
    <Dropdown className="w-100" onToggle={show => { if (!show) setSearch(''); }}>
      <Dropdown.Toggle type="button" variant="outline-secondary" className="w-100 text-start text-wrap" disabled={disabled} aria-label={label}>
        {selected?.full_name || (byName && value) || placeholder}
      </Dropdown.Toggle>
      <Dropdown.Menu className="w-100 shadow-sm">
        <div className="px-2 pb-2">
          <input type="search" className="form-control" placeholder="Search by name" aria-label={`Search ${label}`}
            value={search} onChange={event => setSearch(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
        </div>
        <div className="overflow-auto" style={{ maxHeight: '15rem' }}>
          <Dropdown.Item as="button" type="button" onClick={() => onChange({ target: { name, value: '' } })}>
            {placeholder}
          </Dropdown.Item>
          {matches.map(employee => (
            <Dropdown.Item as="button" type="button" className="text-wrap" key={employee.id}
              active={getValue(employee) === value}
              onClick={() => onChange({ target: { name, value: getValue(employee) } })}>
              {employee.full_name}{employee.designation ? ` (${employee.designation})` : ''}
            </Dropdown.Item>
          ))}
          {!matches.length && <Dropdown.ItemText className="text-muted">No matching employees</Dropdown.ItemText>}
        </div>
      </Dropdown.Menu>
    </Dropdown>
  );
};

export default EmployeeDropdown;
