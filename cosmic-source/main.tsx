import { createRoot } from 'react-dom/client';
import BlackHoleExperience from './BlackHoleExperience';
import './globals.css';

const root = createRoot(document.getElementById('root')!);
root.render(<BlackHoleExperience release={() => root.unmount()} />);
