import { ShadCNDefaultComponents } from '@blocknote/shadcn';

import ToggleSelect from './PostWriteToggleSelectFocus';

export const toggleSelectFocus = {
	Select: {
		...ShadCNDefaultComponents.Select,
		Select: ToggleSelect,
		SelectContent: ToggleSelect.Content,
	},
};
