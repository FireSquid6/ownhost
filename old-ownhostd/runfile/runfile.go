package runfile

import (
	"encoding/json"
	"os"
)

type Runfile struct {
	Id      string
	Image   string
	Command string
	Ports   []int
}

func ReadFromFile(path string) (*Runfile, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	var rf Runfile
	if err := json.Unmarshal(data, &rf); err != nil {
		return nil, err
	}

	return &rf, nil
}

func (r *Runfile) WriteToFile(path string) error {
	data, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(path, data, 0644)
}
