const SVG = 'http://www.w3.org/2000/svg';

/** The padlock of the button and of the lock screen. data-closed on it, or on something around it, closes it (padlock.css). */
export function padlock(): SVGSVGElement {
  const part = (name: string, className: string, attributes: Record<string, string>) => {
    const element = document.createElementNS(SVG, name);
    element.setAttribute('class', className);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  };
  const picture = part('svg', 'padlock', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }) as SVGSVGElement;
  picture.append(
    part('path', 'shackle', { d: 'M7.6 11.6V7.4a4.4 4.4 0 0 1 8.8 0v4.2' }),
    part('rect', 'body', { x: '4.4', y: '10.8', width: '15.2', height: '10.4', rx: '2.7' }),
    part('path', 'keyhole', { d: 'M12 14.9v2.4' }),
  );
  return picture;
}
